const hasSmtpConfig = () =>
  Boolean(
    process.env.SMTP_HOST &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS
  );

/**
 * Send password reset OTP email.
 * Uses nodemailer when installed and SMTP env vars are configured.
 * Falls back to console logging for local development.
 */
const sendOtpEmail = async ({ to, name, otp, expiresInMinutes }) => {
  if (!hasSmtpConfig()) {
    console.log(
      `[OTP-DEV] Password reset OTP for ${to}: ${otp} (expires in ${expiresInMinutes} min)`
    );
    return { sent: false, mode: "console" };
  }

  let nodemailer;
  try {
    nodemailer = require("nodemailer");
  } catch (err) {
    console.warn(
      "[OTP-DEV] nodemailer is not installed. Run 'npm install nodemailer' to send real emails."
    );
    console.log(
      `[OTP-DEV] Password reset OTP for ${to}: ${otp} (expires in ${expiresInMinutes} min)`
    );
    return { sent: false, mode: "console" };
  }

  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === "true" || port === 465;

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  const greeting = name ? `Hello ${name},` : "Hello,";

  await transporter.sendMail({
    from,
    to,
    subject: "Password Reset OTP",
    text: `${greeting}\n\nYour password reset OTP is: ${otp}\nThis OTP will expire in ${expiresInMinutes} minutes.\n\nIf you did not request a password reset, please ignore this email.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
        <h2>Password Reset Request</h2>
        <p>${greeting}</p>
        <p>Use the OTP below to reset your password:</p>
        <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; padding: 12px 16px; background: #f4f4f5; display: inline-block; border-radius: 6px;">
          ${otp}
        </div>
        <p style="margin-top: 16px;">This OTP will expire in <strong>${expiresInMinutes} minutes</strong>.</p>
        <p style="color: #666; font-size: 13px;">If you did not request this, you can safely ignore this email.</p>
      </div>
    `,
  });

  return { sent: true, mode: "smtp" };
};

module.exports = { sendOtpEmail };
