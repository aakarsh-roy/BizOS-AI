/*
  Remembers that this browser has logged in, so the login page only asks the server about an open session
  when there may be one. It is a hint without any rights: the session itself is in cookies scripts cannot read.
*/
const KEY = "signed-in";

export const signedIn = {
  get(): boolean {
    try {
      return localStorage.getItem(KEY) === "1";
    } catch {
      return false;
    }
  },
  set(value: boolean) {
    try {
      if (value) localStorage.setItem(KEY, "1");
      else localStorage.removeItem(KEY);
    } catch {
      // Storage can be blocked. The login form then simply stays open.
    }
  },
};
