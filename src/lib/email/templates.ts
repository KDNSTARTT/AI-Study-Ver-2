// The two transactional email templates (phase 9a): the password-reset link
// and the sign-up OTP code. Pure functions returning { subject, html, text }
// payloads the transport sends as-is. Copy is Vietnamese (the app's default
// locale) and holds no em-dash, like every other user-facing string.

export const RESET_LINK_MINUTES = 60;
export const OTP_CODE_MINUTES = 10;

export interface BuiltEmail {
  subject: string;
  html: string;
  text: string;
}

export interface PasswordResetEmailInput {
  resetUrl: string;
  minutes?: number;
}

export function buildPasswordResetEmail(input: PasswordResetEmailInput): BuiltEmail {
  const minutes = input.minutes ?? RESET_LINK_MINUTES;
  const subject = "Đặt lại mật khẩu AI Study";
  const intro =
    "Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản AI Study của bạn. Liên kết dưới đây chỉ dùng được một lần và hết hạn sau " +
    minutes +
    " phút.";
  const outro = "Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này, mật khẩu hiện tại vẫn còn hiệu lực.";

  return {
    subject,
    html: [
      "<p>" + intro + "</p>",
      '<p><a href="' + input.resetUrl + '">Đặt lại mật khẩu</a></p>',
      "<p>Nếu nút không hoạt động, dán liên kết này vào trình duyệt:</p>",
      "<p>" + input.resetUrl + "</p>",
      "<p>" + outro + "</p>",
    ].join(""),
    text: [intro, "", input.resetUrl, "", outro].join("\n"),
  };
}

export interface OtpEmailInput {
  code: string;
  minutes?: number;
}

export function buildOtpEmail(input: OtpEmailInput): BuiltEmail {
  const minutes = input.minutes ?? OTP_CODE_MINUTES;
  const subject = "Mã xác thực AI Study: " + input.code;
  const intro =
    "Mã xác thực đăng ký tài khoản AI Study của bạn là " + input.code + ". Mã hết hạn sau " + minutes + " phút.";
  const outro = "Nếu bạn không đăng ký tài khoản, hãy bỏ qua email này.";

  return {
    subject,
    html: [
      "<p>" + intro + "</p>",
      '<p style="font-size:28px;font-weight:bold;letter-spacing:4px">' + input.code + "</p>",
      "<p>" + outro + "</p>",
    ].join(""),
    text: [intro, "", outro].join("\n"),
  };
}
