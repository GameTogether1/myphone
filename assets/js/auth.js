/**
 * 一块掌机 (myphone) 会员与充值系统模块
 * 与全站共用 Supabase 账号与 GameTogether 会员表：
 * - 登录 / 注册 / 记住邮箱 / 密码强度提示
 * - 忘记密码（邮箱 OTP 验证码自助重置 + 管理员微信兜底）
 * - 修改密码（含 PASSWORD_RECOVERY 自动唤起）
 * - 会员开通（微信收款码 + 32 位当日订单号查重验证）
 * - 下载/扫码权限校验（会员无限获取；非会员每日免费获取 1 款游戏，同款当日可重复获取）
 */
(() => {
  const SUPABASE_URL = 'https://szeedpcuharbupkjrnob.supabase.co';
  const SUPABASE_ANON_KEY =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN6ZWVkcGN1aGFyYnVwa2pybm9iIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI1NTY3MDAsImV4cCI6MjA4ODEzMjcwMH0.7Qhchq8-NJG_Yqpx40r2idwt9iN98Hg63cHWIZ8lMTY';
  const VIP_QR_URL = 'https://pub-1f2ba50106ed4026bd217cd777924d22.r2.dev/QR.png';
  const ADMIN_WECHAT = 'GameTogether1';

  let supabaseClient = null;
  try {
    if (window.supabase && typeof window.supabase.createClient === 'function') {
      supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    }
  } catch (err) {
    console.error('Supabase 初始化失败:', err);
  }

  let currentUser = null;
  let currentUserProfile = null;
  const authListeners = new Set();

  function notifyAuthChange() {
    authListeners.forEach((fn) => {
      try {
        fn({ user: currentUser, profile: currentUserProfile });
      } catch (e) {
        console.error(e);
      }
    });
  }

  // ===== 日期工具（与 myswitch / mygame 云端字段格式保持完全一致） =====
  function getTodayDateStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function getTodayCompactDateStr() {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  }

  function withTimeout(promise, ms = 15000) {
    return Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('请求超时，请检查网络后重试')), ms)),
    ]);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ===== 全站 Toast =====
  window.showToast = function showToast(msg, type = 'info') {
    const container = document.getElementById('gtToastContainer');
    if (!container) return;
    const icons = {
      success: '✓',
      error: '✕',
      warning: '!',
      info: 'i',
    };
    const toast = document.createElement('div');
    toast.className = `gt-toast gt-toast-${type}`;
    toast.innerHTML = `<span class="gt-toast-icon">${icons[type] || 'i'}</span><span class="gt-toast-msg">${escapeHtml(msg)}</span>`;
    container.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 260);
    }, 3200);
  };

  function shakeEl(el) {
    if (!el) return;
    el.classList.remove('gt-shake');
    void el.offsetWidth;
    el.classList.add('gt-shake');
    setTimeout(() => el.classList.remove('gt-shake'), 480);
  }

  // ===== 密码强度提示 =====
  function bindPasswordStrength(inputId, wrapId, indicatorId) {
    const input = document.getElementById(inputId);
    const wrap = document.getElementById(wrapId);
    const indicator = document.getElementById(indicatorId);
    if (!input || !wrap || !indicator) return;
    input.addEventListener('input', () => {
      const val = input.value;
      if (!val) {
        wrap.classList.add('hidden');
        return;
      }
      wrap.classList.remove('hidden');
      let score = 0;
      if (val.length >= 6) score++;
      if (val.length >= 10) score++;
      if (/[A-Z]/.test(val) && /[a-z]/.test(val)) score++;
      if (/\d/.test(val)) score++;
      if (/[^A-Za-z0-9]/.test(val)) score++;
      if (score <= 1) {
        indicator.textContent = '弱';
        indicator.style.color = '#f43f5e';
      } else if (score <= 3) {
        indicator.textContent = '中';
        indicator.style.color = '#f59e0b';
      } else {
        indicator.textContent = '强 ✓';
        indicator.style.color = '#10b981';
      }
    });
  }

  // ===== 弹窗开关辅助 =====
  function openOverlay(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeOverlay(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('hidden');
    const anyOpen = document.querySelector('.modal-backdrop:not(.hidden), .gt-overlay:not(.hidden)');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  // ===== 登录 / 注册弹窗 =====
  function switchToLogin() {
    document.getElementById('gtTabLogin')?.classList.add('active');
    document.getElementById('gtTabRegister')?.classList.remove('active');
    document.getElementById('gtLoginForm')?.classList.remove('hidden');
    document.getElementById('gtRegisterForm')?.classList.add('hidden');
  }

  function switchToRegister() {
    document.getElementById('gtTabRegister')?.classList.add('active');
    document.getElementById('gtTabLogin')?.classList.remove('active');
    document.getElementById('gtRegisterForm')?.classList.remove('hidden');
    document.getElementById('gtLoginForm')?.classList.add('hidden');
  }

  function openAuthModal() {
    const saved = localStorage.getItem('gt_last_email');
    const emailEl = document.getElementById('gtLoginEmail');
    if (saved && emailEl && !emailEl.value) emailEl.value = saved;
    switchToLogin();
    openOverlay('gtAuthOverlay');
    setTimeout(() => (emailEl?.value ? document.getElementById('gtLoginPassword')?.focus() : emailEl?.focus()), 50);
  }

  function closeAuthModal() {
    closeOverlay('gtAuthOverlay');
    document.getElementById('gtLoginForm')?.reset();
    document.getElementById('gtRegisterForm')?.reset();
    document.getElementById('gtRegPwdStrength')?.classList.add('hidden');
  }

  // ===== 忘记密码弹窗 =====
  let forgotTargetEmail = '';
  let forgotResendTimer = null;

  function clearForgotCooldown() {
    clearInterval(forgotResendTimer);
    forgotResendTimer = null;
    const btn = document.getElementById('gtForgotResendBtn');
    if (btn) {
      btn.disabled = false;
      btn.textContent = '重新发送';
    }
  }

  function startForgotCooldown() {
    clearForgotCooldown();
    const btn = document.getElementById('gtForgotResendBtn');
    if (!btn) return;
    let sec = 60;
    btn.disabled = true;
    btn.textContent = `${sec}s 后重发`;
    forgotResendTimer = setInterval(() => {
      sec--;
      if (sec <= 0) {
        clearForgotCooldown();
      } else {
        btn.textContent = `${sec}s 后重发`;
      }
    }, 1000);
  }

  function openForgotModal() {
    clearForgotCooldown();
    forgotTargetEmail = '';
    document.getElementById('gtForgotStep1')?.classList.remove('hidden');
    document.getElementById('gtForgotStep2')?.classList.add('hidden');
    document.getElementById('gtForgotStep1')?.reset();
    document.getElementById('gtForgotStep2')?.reset();
    const saved = localStorage.getItem('gt_last_email');
    const input = document.getElementById('gtForgotEmail');
    if (saved && input) input.value = saved;
    openOverlay('gtForgotOverlay');
  }

  function closeForgotModal() {
    clearForgotCooldown();
    closeOverlay('gtForgotOverlay');
  }

  async function sendRecoveryCode(email, btn, origText) {
    if (!supabaseClient) {
      window.showToast('系统离线，请稍后重试', 'error');
      return false;
    }
    btn.disabled = true;
    btn.textContent = '发送中...';
    try {
      const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + window.location.pathname,
      });
      if (error) {
        let msg = error.message || '发送失败';
        if (msg.includes('rate limit') || msg.includes('seconds')) msg = '发送过于频繁，请稍后再试';
        else if (msg.includes('Invalid email')) msg = '邮箱格式不正确';
        window.showToast(msg, 'error');
        return false;
      }
      window.showToast('验证码已发送，请查收邮箱（注意垃圾箱）', 'success');
      return true;
    } catch {
      window.showToast('发送失败，请稍后重试', 'error');
      return false;
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  // ===== 修改密码弹窗 =====
  function openChangePwdModal() {
    document.getElementById('gtChangePwdForm')?.reset();
    document.getElementById('gtChangePwdStrength')?.classList.add('hidden');
    openOverlay('gtChangePwdOverlay');
  }

  function closeChangePwdModal() {
    closeOverlay('gtChangePwdOverlay');
  }

  // ===== 会员限制 / 充值 / 订单验证弹窗 =====
  function openMemberLimitModal() {
    openOverlay('gtMemberOverlay');
  }

  function closeMemberLimitModal() {
    closeOverlay('gtMemberOverlay');
  }

  function openVipModal() {
    const img = document.getElementById('gtVipQrImg');
    if (img && !img.getAttribute('src')) img.src = VIP_QR_URL;
    openOverlay('gtVipOverlay');
  }

  function closeVipModal() {
    closeOverlay('gtVipOverlay');
  }

  function openOrderModal() {
    const input = document.getElementById('gtOrderNumber');
    const lenEl = document.getElementById('gtOrderLen');
    const submitBtn = document.getElementById('gtSubmitOrderBtn');
    const dotsWrap = document.getElementById('gtOrderDots');
    if (dotsWrap && !dotsWrap.children.length) {
      dotsWrap.innerHTML = Array.from({ length: 32 }, () => '<span class="gt-order-dot"></span>').join('');
    }
    if (input) input.value = '';
    if (lenEl) lenEl.textContent = '0 / 32';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '验证并开通';
    }
    dotsWrap?.querySelectorAll('.gt-order-dot').forEach((d) => d.classList.remove('filled'));
    openOverlay('gtOrderOverlay');
    setTimeout(() => input?.focus(), 60);
  }

  function closeOrderModal() {
    closeOverlay('gtOrderOverlay');
  }

  // ===== 顶部导航栏用户 UI =====
  function updateAuthUI() {
    const section = document.getElementById('authSection');
    if (!section) return;

    if (!currentUser) {
      section.innerHTML = `
        <button type="button" class="gt-login-btn" id="gtLoginBtn">
          <span class="gt-login-icon">👤</span>
          <span>登录 / 会员</span>
        </button>
      `;
      document.getElementById('gtLoginBtn')?.addEventListener('click', openAuthModal);
      notifyAuthChange();
      return;
    }

    const email = currentUser.email || '';
    const name = email.split('@')[0] || '用户';
    const initial = name.charAt(0).toUpperCase();
    const isMember = currentUserProfile?.is_member === true;

    section.innerHTML = `
      <div class="gt-user-menu" id="gtUserMenu">
        <button type="button" class="gt-user-trigger" id="gtUserTrigger" aria-expanded="false">
          <span class="gt-user-avatar">${escapeHtml(initial)}</span>
          <span class="gt-user-name">${escapeHtml(name)}</span>
          ${isMember ? '<span class="gt-vip-badge" title="终身会员">👑 VIP</span>' : '<span class="gt-free-badge">免费</span>'}
          <span class="gt-user-caret">▾</span>
        </button>
        <div class="gt-user-dropdown" id="gtUserDropdown">
          <div class="gt-dropdown-head">
            <div class="gt-dropdown-email">${escapeHtml(email)}</div>
            <div class="gt-dropdown-status ${isMember ? 'is-vip' : ''}">
              ${isMember ? '👑 终身会员 · 全站无限下载' : '免费账号 · 每日限领 1 款'}
            </div>
          </div>
          ${
            !isMember
              ? '<button type="button" class="gt-dropdown-item gt-item-vip" id="gtMenuVipBtn">👑 开通终身会员</button>'
              : ''
          }
          <button type="button" class="gt-dropdown-item" id="gtMenuChangePwdBtn">🔑 修改密码</button>
          <div class="gt-dropdown-divider"></div>
          <button type="button" class="gt-dropdown-item gt-item-danger" id="gtMenuLogoutBtn">🚪 退出登录</button>
        </div>
      </div>
    `;

    const menu = document.getElementById('gtUserMenu');
    const trigger = document.getElementById('gtUserTrigger');
    trigger?.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = menu.classList.toggle('open');
      trigger.setAttribute('aria-expanded', String(open));
    });

    document.getElementById('gtMenuVipBtn')?.addEventListener('click', () => {
      menu?.classList.remove('open');
      openVipModal();
    });
    document.getElementById('gtMenuChangePwdBtn')?.addEventListener('click', () => {
      menu?.classList.remove('open');
      openChangePwdModal();
    });
    document.getElementById('gtMenuLogoutBtn')?.addEventListener('click', async () => {
      menu?.classList.remove('open');
      if (supabaseClient) await supabaseClient.auth.signOut();
      currentUser = null;
      currentUserProfile = null;
      updateAuthUI();
      window.showToast('已退出登录', 'info');
    });

    notifyAuthChange();
  }

  // ===== Supabase 数据读取 =====
  async function fetchUserProfile() {
    if (!currentUser || !supabaseClient) {
      currentUserProfile = null;
      return;
    }
    try {
      const { data, error } = await supabaseClient
        .from('GameTogether')
        .select('*')
        .eq('id', currentUser.id)
        .single();
      currentUserProfile = !error && data ? data : { is_member: false };
    } catch {
      currentUserProfile = { is_member: false };
    }
  }

  async function checkAuthStatus() {
    if (!supabaseClient) {
      updateAuthUI();
      return;
    }
    try {
      const {
        data: { session },
        error,
      } = await supabaseClient.auth.getSession();
      if (error || !session) {
        currentUser = null;
        currentUserProfile = null;
        updateAuthUI();
        return;
      }
      currentUser = session.user;
      await fetchUserProfile();
      updateAuthUI();
    } catch {
      currentUser = null;
      currentUserProfile = null;
      updateAuthUI();
    }
  }

  // ===== 下载 / 扫码权限校验（与全站共用每日额度） =====
  function isGameUnlocked(gameId) {
    if (!currentUser || !currentUserProfile) return false;
    if (currentUserProfile.is_member === true) return true;
    const today = getTodayDateStr();
    return (
      currentUserProfile.daily_download_date === today &&
      currentUserProfile.daily_download_game_id &&
      String(currentUserProfile.daily_download_game_id) === String(gameId)
    );
  }

  async function checkDownloadAccess(gameId) {
    if (!currentUser) {
      window.showToast('请先登录后再获取夸克网盘资源', 'warning');
      openAuthModal();
      return false;
    }
    if (currentUserProfile?.is_member === true) return true;
    if (!supabaseClient) {
      window.showToast('系统离线，请稍后再试', 'error');
      return false;
    }

    const today = getTodayDateStr();
    const gameKey = String(gameId);

    try {
      const { data, error } = await withTimeout(
        supabaseClient
          .from('GameTogether')
          .select('daily_download_count, daily_download_date, daily_download_game_id, is_member')
          .eq('id', currentUser.id)
          .single()
      );

      if (error || !data) {
        window.showToast('查询下载额度失败，请稍后重试', 'error');
        return false;
      }

      if (data.is_member === true) {
        currentUserProfile = { ...currentUserProfile, ...data, is_member: true };
        updateAuthUI();
        return true;
      }

      let count = data.daily_download_count || 0;
      const date = data.daily_download_date;
      let allowedGameId = data.daily_download_game_id;

      // 跨天自动重置
      if (date !== today) {
        count = 0;
        allowedGameId = null;
        await withTimeout(
          supabaseClient
            .from('GameTogether')
            .update({
              daily_download_count: 0,
              daily_download_date: today,
              daily_download_game_id: null,
            })
            .eq('id', currentUser.id)
        );
      }

      // 当日已获取的同一款游戏不限次数
      if (allowedGameId && String(allowedGameId) === gameKey) {
        currentUserProfile = {
          ...currentUserProfile,
          daily_download_count: count,
          daily_download_date: today,
          daily_download_game_id: allowedGameId,
        };
        return true;
      }

      // 非会员每日已达上限
      if (count >= 1) {
        openMemberLimitModal();
        return false;
      }

      // 首次获取：云端记录次数与游戏 ID
      const { error: updateError } = await withTimeout(
        supabaseClient
          .from('GameTogether')
          .update({
            daily_download_count: count + 1,
            daily_download_date: today,
            daily_download_game_id: gameKey,
          })
          .eq('id', currentUser.id)
      );
      if (updateError) throw updateError;

      currentUserProfile = {
        ...currentUserProfile,
        daily_download_count: count + 1,
        daily_download_date: today,
        daily_download_game_id: gameKey,
      };
      window.showToast('已使用今日免费名额（开通会员可享全站无限获取）', 'info');
      notifyAuthChange();
      return true;
    } catch (err) {
      console.error('下载额度校验失败:', err);
      window.showToast(err?.message || '网络异常，请稍后重试', 'error');
      return false;
    }
  }

  // ===== 表单提交处理 =====
  async function handleLoginSubmit(e) {
    e.preventDefault();
    if (!supabaseClient) {
      window.showToast('系统离线，请稍后再试', 'error');
      return;
    }
    const btn = document.getElementById('gtLoginSubmit');
    const email = document.getElementById('gtLoginEmail').value.trim();
    const password = document.getElementById('gtLoginPassword').value;
    btn.disabled = true;
    btn.textContent = '登录中...';
    try {
      const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) throw error;
      localStorage.setItem('gt_last_email', data.user?.email || email);
      currentUser = data.user;
      await fetchUserProfile();
      updateAuthUI();
      closeAuthModal();
      window.showToast('登录成功', 'success');
    } catch (err) {
      let msg = err?.message || '登录失败';
      if (msg.includes('Invalid login credentials')) msg = '邮箱或密码错误';
      else if (msg.includes('Email not confirmed')) msg = '请先前往邮箱完成验证后再登录';
      window.showToast(msg, 'error');
      shakeEl(document.getElementById('gtAuthDialog'));
    } finally {
      btn.disabled = false;
      btn.textContent = '立即登录';
    }
  }

  async function handleRegisterSubmit(e) {
    e.preventDefault();
    if (!supabaseClient) {
      window.showToast('系统离线，请稍后再试', 'error');
      return;
    }
    const email = document.getElementById('gtRegEmail').value.trim().toLowerCase();
    const pwd = document.getElementById('gtRegPassword').value;
    const confirm = document.getElementById('gtRegConfirm').value;

    if (!email) {
      window.showToast('请输入邮箱地址', 'error');
      return;
    }
    if (pwd.length < 6) {
      window.showToast('密码至少需要 6 位', 'error');
      shakeEl(document.getElementById('gtAuthDialog'));
      return;
    }
    if (pwd !== confirm) {
      window.showToast('两次输入的密码不一致', 'error');
      shakeEl(document.getElementById('gtAuthDialog'));
      return;
    }

    const btn = document.getElementById('gtRegSubmit');
    btn.disabled = true;
    btn.textContent = '注册中...';
    try {
      const { error } = await supabaseClient.auth.signUp({ email, password: pwd });
      if (error) {
        let msg = error.message || '注册失败';
        if (msg.includes('already registered')) {
          msg = '该邮箱已注册，请直接登录';
          switchToLogin();
        } else if (msg.includes('rate limit')) {
          msg = '操作过于频繁，请稍后再试';
        } else if (msg.includes('Invalid email')) {
          msg = '邮箱格式不正确';
        }
        window.showToast(msg, 'error');
        shakeEl(document.getElementById('gtAuthDialog'));
        return;
      }
      localStorage.setItem('gt_last_email', email);
      window.showToast('注册成功！请查收验证邮件后登录', 'success');
      document.getElementById('gtRegisterForm')?.reset();
      switchToLogin();
      const loginEmailEl = document.getElementById('gtLoginEmail');
      if (loginEmailEl) loginEmailEl.value = email;
    } catch {
      window.showToast('注册失败，请稍后重试', 'error');
      shakeEl(document.getElementById('gtAuthDialog'));
    } finally {
      btn.disabled = false;
      btn.textContent = '立即注册';
    }
  }

  async function handleChangePwdSubmit(e) {
    e.preventDefault();
    if (!supabaseClient) {
      window.showToast('系统离线', 'error');
      return;
    }
    const newPwd = document.getElementById('gtNewPassword').value;
    const confirmPwd = document.getElementById('gtConfirmNewPassword').value;
    if (newPwd.length < 6) {
      window.showToast('新密码至少需要 6 位', 'error');
      return;
    }
    if (newPwd !== confirmPwd) {
      window.showToast('两次输入的新密码不一致', 'error');
      return;
    }
    const btn = document.getElementById('gtChangePwdSubmit');
    btn.disabled = true;
    btn.textContent = '提交中...';
    try {
      const { error } = await supabaseClient.auth.updateUser({ password: newPwd });
      if (error) throw error;
      if (window.location.hash && (window.location.hash.includes('type=recovery') || window.location.hash.includes('access_token'))) {
        history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      window.showToast('密码修改成功', 'success');
      closeChangePwdModal();
    } catch (err) {
      window.showToast('修改失败：' + (err?.message || '请稍后重试'), 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '确认修改';
    }
  }

  async function handleOrderSubmit() {
    if (!currentUser) {
      window.showToast('请先登录账号', 'warning');
      closeOrderModal();
      openAuthModal();
      return;
    }
    const input = document.getElementById('gtOrderNumber');
    const submitBtn = document.getElementById('gtSubmitOrderBtn');
    const dialog = document.getElementById('gtOrderDialog');
    const orderNo = (input?.value || '').trim();

    if (!/^\d{32}$/.test(orderNo) || orderNo.substring(10, 18) !== getTodayCompactDateStr()) {
      window.showToast('订单号无效，请核对当日 32 位微信支付订单号', 'error');
      shakeEl(dialog);
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = '验证中...';
    try {
      const { data: existingOrder, error: checkError } = await withTimeout(
        supabaseClient
          .from('GameTogether')
          .select('id, order_id')
          .eq('order_id', orderNo)
          .maybeSingle()
      );
      if (checkError) throw checkError;
      if (existingOrder) {
        window.showToast('该订单号已被使用', 'error');
        shakeEl(dialog);
        submitBtn.disabled = false;
        submitBtn.textContent = '验证并开通';
        return;
      }

      const { error: updateError } = await withTimeout(
        supabaseClient
          .from('GameTogether')
          .update({ is_member: true, order_id: orderNo })
          .eq('id', currentUser.id)
      );
      if (updateError) throw updateError;

      currentUserProfile = { ...(currentUserProfile || {}), is_member: true, order_id: orderNo };
      window.showToast('🎉 终身会员开通成功！全站资源已无限解锁', 'success');
      closeOrderModal();
      updateAuthUI();
    } catch (err) {
      window.showToast('验证失败：' + (err?.message || '请稍后重试'), 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = '验证并开通';
    }
  }

  // ===== 暴露全局 API 供 app.js 调用 =====
  window.gtAuth = {
    getUser: () => currentUser,
    getProfile: () => currentUserProfile,
    isMember: () => currentUserProfile?.is_member === true,
    isGameUnlocked,
    checkDownloadAccess,
    openAuthModal,
    openVipModal,
    onAuthChange: (cb) => {
      if (typeof cb === 'function') authListeners.add(cb);
      return () => authListeners.delete(cb);
    },
  };

  // ===== 初始化绑定 =====
  document.addEventListener('DOMContentLoaded', () => {
    // 关闭下拉菜单
    document.addEventListener('click', (e) => {
      const menu = document.getElementById('gtUserMenu');
      if (menu && !menu.contains(e.target)) {
        menu.classList.remove('open');
        document.getElementById('gtUserTrigger')?.setAttribute('aria-expanded', 'false');
      }
    });

    // 登录 / 注册弹窗事件
    document.getElementById('gtAuthClose')?.addEventListener('click', closeAuthModal);
    document.getElementById('gtAuthOverlay')?.addEventListener('click', (e) => {
      if (e.target.id === 'gtAuthOverlay') closeAuthModal();
    });
    document.getElementById('gtTabLogin')?.addEventListener('click', switchToLogin);
    document.getElementById('gtTabRegister')?.addEventListener('click', switchToRegister);
    document.getElementById('gtSwitchToRegister')?.addEventListener('click', switchToRegister);
    document.getElementById('gtSwitchToLogin')?.addEventListener('click', switchToLogin);
    document.getElementById('gtLoginForm')?.addEventListener('submit', handleLoginSubmit);
    document.getElementById('gtRegisterForm')?.addEventListener('submit', handleRegisterSubmit);

    // 密码可见性切换
    document.querySelectorAll('.gt-toggle-pwd').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.target);
        if (!target) return;
        const show = target.type === 'password';
        target.type = show ? 'text' : 'password';
        btn.textContent = show ? '🙈' : '👁️';
      });
    });

    bindPasswordStrength('gtRegPassword', 'gtRegPwdStrength', 'gtRegStrengthText');
    bindPasswordStrength('gtNewPassword', 'gtChangePwdStrength', 'gtChangeStrengthText');

    // 忘记密码流程
    document.getElementById('gtForgotLink')?.addEventListener('click', (e) => {
      e.preventDefault();
      closeAuthModal();
      openForgotModal();
    });
    document.getElementById('gtForgotClose')?.addEventListener('click', closeForgotModal);
    document.getElementById('gtForgotOverlay')?.addEventListener('click', (e) => {
      if (e.target.id === 'gtForgotOverlay') closeForgotModal();
    });
    document.getElementById('gtCopyWechatBtn')?.addEventListener('click', () => {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(ADMIN_WECHAT).then(
          () => window.showToast(`已复制管理员微信：${ADMIN_WECHAT}`, 'success'),
          () => window.showToast(`管理员微信：${ADMIN_WECHAT}`, 'info')
        );
      } else {
        window.showToast(`管理员微信：${ADMIN_WECHAT}`, 'info');
      }
    });
    document.getElementById('gtForgotStep1')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('gtForgotEmail').value.trim().toLowerCase();
      if (!email) {
        window.showToast('请输入注册邮箱', 'error');
        return;
      }
      const ok = await sendRecoveryCode(email, document.getElementById('gtForgotSendBtn'), '发送验证码');
      if (ok) {
        forgotTargetEmail = email;
        document.getElementById('gtForgotEmailDisplay').textContent = email;
        document.getElementById('gtForgotStep1').classList.add('hidden');
        document.getElementById('gtForgotStep2').classList.remove('hidden');
        startForgotCooldown();
        document.getElementById('gtForgotCode')?.focus();
      }
    });
    document.getElementById('gtForgotResendBtn')?.addEventListener('click', async () => {
      const btn = document.getElementById('gtForgotResendBtn');
      if (!forgotTargetEmail || btn.disabled) return;
      const ok = await sendRecoveryCode(forgotTargetEmail, btn, '重新发送');
      if (ok) startForgotCooldown();
    });
    document.getElementById('gtForgotBackBtn')?.addEventListener('click', () => {
      clearForgotCooldown();
      document.getElementById('gtForgotStep2').classList.add('hidden');
      document.getElementById('gtForgotStep1').classList.remove('hidden');
    });
    document.getElementById('gtForgotStep2')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!supabaseClient) {
        window.showToast('系统离线，请稍后重试', 'error');
        return;
      }
      const token = document.getElementById('gtForgotCode').value.trim();
      const newPwd = document.getElementById('gtForgotNewPwd').value;
      const confirmPwd = document.getElementById('gtForgotConfirmPwd').value;
      if (!token) {
        window.showToast('请输入邮件中的验证码', 'error');
        return;
      }
      if (newPwd.length < 6) {
        window.showToast('新密码至少需要 6 位', 'error');
        return;
      }
      if (newPwd !== confirmPwd) {
        window.showToast('两次输入的密码不一致', 'error');
        return;
      }
      const btn = document.getElementById('gtForgotVerifyBtn');
      btn.disabled = true;
      btn.textContent = '验证中...';
      try {
        const { data, error: verifyErr } = await supabaseClient.auth.verifyOtp({
          email: forgotTargetEmail,
          token,
          type: 'recovery',
        });
        if (verifyErr) {
          let msg = verifyErr.message || '验证码无效';
          if (msg.includes('expired') || msg.includes('invalid') || msg.includes('Token')) {
            msg = '验证码无效或已过期，请核对或重新发送';
          }
          window.showToast(msg, 'error');
          return;
        }
        const { error: updateErr } = await supabaseClient.auth.updateUser({ password: newPwd });
        if (updateErr) {
          let msg = updateErr.message || '修改失败';
          if (msg.includes('same as the old password')) msg = '新密码不能与旧密码相同';
          window.showToast('密码修改失败：' + msg, 'error');
          return;
        }
        if (data?.user) {
          currentUser = data.user;
          await fetchUserProfile();
          updateAuthUI();
        }
        window.showToast('密码重置成功！已为您自动登录', 'success');
        closeForgotModal();
      } catch {
        window.showToast('重置失败，请稍后重试', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '验证并修改密码';
      }
    });

    // 修改密码弹窗
    document.getElementById('gtChangePwdClose')?.addEventListener('click', closeChangePwdModal);
    document.getElementById('gtChangePwdOverlay')?.addEventListener('click', (e) => {
      if (e.target.id === 'gtChangePwdOverlay') closeChangePwdModal();
    });
    document.getElementById('gtChangePwdForm')?.addEventListener('submit', handleChangePwdSubmit);

    // 会员额度限制弹窗
    document.getElementById('gtMemberClose')?.addEventListener('click', closeMemberLimitModal);
    document.getElementById('gtCancelMemberBtn')?.addEventListener('click', closeMemberLimitModal);
    document.getElementById('gtMemberOverlay')?.addEventListener('click', (e) => {
      if (e.target.id === 'gtMemberOverlay') closeMemberLimitModal();
    });
    document.getElementById('gtGotoVipBtn')?.addEventListener('click', () => {
      closeMemberLimitModal();
      openVipModal();
    });

    // 开通会员 / 充值弹窗
    document.getElementById('gtVipClose')?.addEventListener('click', closeVipModal);
    document.getElementById('gtVipOverlay')?.addEventListener('click', (e) => {
      if (e.target.id === 'gtVipOverlay') closeVipModal();
    });
    document.getElementById('gtPaidBtn')?.addEventListener('click', () => {
      closeVipModal();
      openOrderModal();
    });

    // 订单号验证弹窗
    const orderInput = document.getElementById('gtOrderNumber');
    orderInput?.addEventListener('input', (e) => {
      const val = e.target.value.replace(/\D/g, '').slice(0, 32);
      orderInput.value = val;
      const lenEl = document.getElementById('gtOrderLen');
      if (lenEl) lenEl.textContent = `${val.length} / 32`;
      document.querySelectorAll('#gtOrderDots .gt-order-dot').forEach((dot, i) => {
        dot.classList.toggle('filled', i < val.length);
      });
      const submitBtn = document.getElementById('gtSubmitOrderBtn');
      if (submitBtn) submitBtn.disabled = val.length !== 32;
    });
    document.getElementById('gtCancelOrderBtn')?.addEventListener('click', closeOrderModal);
    document.getElementById('gtOrderOverlay')?.addEventListener('click', (e) => {
      if (e.target.id === 'gtOrderOverlay') closeOrderModal();
    });
    document.getElementById('gtSubmitOrderBtn')?.addEventListener('click', handleOrderSubmit);

    // ESC 键关闭当前打开的会员相关弹窗
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const overlays = [
        'gtOrderOverlay',
        'gtVipOverlay',
        'gtMemberOverlay',
        'gtChangePwdOverlay',
        'gtForgotOverlay',
        'gtAuthOverlay',
      ];
      for (const id of overlays) {
        const el = document.getElementById(id);
        if (el && !el.classList.contains('hidden')) {
          closeOverlay(id);
          e.stopPropagation();
          return;
        }
      }
    });

    // 监听 Supabase 密码找回回调
    if (supabaseClient) {
      supabaseClient.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          setTimeout(async () => {
            if (session?.user) {
              currentUser = session.user;
              await fetchUserProfile();
              updateAuthUI();
            }
            openChangePwdModal();
            window.showToast('验证通过，请设置您的新密码', 'info');
          }, 0);
        }
      });
    }

    checkAuthStatus();
  });
})();
