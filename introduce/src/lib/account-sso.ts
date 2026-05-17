const buildAccountUrl = (path: 'login' | 'register', redirect = 'https://studyflow.1037solo.com/workspace') => {
  const url = new URL(`/${path}`, 'https://account.1037solo.com');
  url.searchParams.set('client_id', 'introduce');
  url.searchParams.set('redirect', redirect);
  return url.toString();
};

export const ACCOUNT_LOGIN_URL = buildAccountUrl('login');
export const ACCOUNT_REGISTER_URL = buildAccountUrl('register');
