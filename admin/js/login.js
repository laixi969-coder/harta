const form = document.getElementById('login');
form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  const error = document.getElementById('error');
  error.textContent = '';
  button.disabled = true;
  try {
    const response = await fetch('/api/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), admin: true }),
    });
    const result = await response.json();
    if (!response.ok || !result.isAdmin) throw new Error(result.error || '需要管理员账号');
    location.replace('/admin' + location.hash);
  } catch (reason) {
    error.textContent = reason.message || '登录失败，请重试。';
    button.disabled = false;
  }
});
