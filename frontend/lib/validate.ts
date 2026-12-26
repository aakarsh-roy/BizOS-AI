export const PASSWORD_MIN = 10;

export function checkName(value: string): string | undefined {
  return value.trim() ? undefined : "Enter your name";
}

export function checkEmail(value: string): string | undefined {
  if (!value.trim()) return "Enter your email address";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? undefined : "Enter an email address like name@example.com";
}

export function checkNewPassword(value: string): string | undefined {
  if (!value) return "Choose a password";
  return value.length >= PASSWORD_MIN ? undefined : `Use at least ${PASSWORD_MIN} characters`;
}
