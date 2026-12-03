const nodemailer = require('nodemailer');
const {parseBoolean} = require('../configs/env');

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const isEmailSimulationAllowed = () => {
  const nodeEnv = String(process.env.NODE_ENV || 'development').trim().toLowerCase();
  const configured = parseBoolean(process.env.ALLOW_EMAIL_SIMULATION, nodeEnv !== 'production');

  return nodeEnv !== 'production' && configured === true;
};

const handleMissingTransporter = () => {
  if (!isEmailSimulationAllowed()) {
    const error = new Error('Email delivery is not configured');
    error.code = 'EMAIL_NOT_CONFIGURED';
    throw error;
  }

  return {simulated: true};
};

const createTransporter = () => {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT) || 587;
  const user = process.env.SMTP_USER || process.env.EMAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.EMAIL_PASS;

  if (!user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: {
      user,
      pass,
    },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
    tls: {
      rejectUnauthorized: false,
    },
  });
};

const safeSendMail = async (transporter, mailOptions) => {
  try {
    return await transporter.sendMail(mailOptions);
  } catch (err) {
    console.warn(`[MailService Warning] Email dispatch failed (${err.code || err.message}).`);
    if (isEmailSimulationAllowed()) {
      return { simulated: true, error: err.message };
    }
    return { error: err.message, code: err.code || 'EMAIL_SEND_FAILED' };
  }
};

const getAppUrl = () => {
  if (process.env.APP_URL) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  if (process.env.NODE_ENV === 'production') {
    return 'https://kairo-sengmey-dev.duckdns.org';
  }
  return `http://localhost:${process.env.PORT || 8080}`;
};

const getFromHeader = () => {
  const sender = process.env.SMTP_USER || process.env.EMAIL_USER || 'noreply@kairo.com';
  return process.env.SMTP_FROM || `KAIRO <${sender}>`;
};

const getFrontendUrl = () => {
  const configuredUrl = process.env.FRONTEND_URL || process.env.WEB_APP_URL;
  if (configuredUrl) {
    return String(configuredUrl).replace(/\/+$/, '');
  }

  if (process.env.NODE_ENV === 'production') {
    return getAppUrl();
  }

  return 'http://localhost:5173';
};

// Send verification link email
const sendVerificationEmail = async (to, token, userName = 'Developer') => {
  const appUrl = getAppUrl();
  const verificationLink = `${appUrl}/api/v1/developers/verify-email?token=${encodeURIComponent(token)}`;
  const safeUserName = escapeHtml(userName);
  const safeVerificationLink = escapeHtml(verificationLink);
  const transporter = createTransporter();

  if (!transporter) {
    return handleMissingTransporter();
  }

  return safeSendMail(transporter, {
    from: getFromHeader(),
    to,
    subject: 'Confirm your email address - KAIRO',
    html: `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        .container {
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
          line-height: 1.6;
          color: #333;
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
          border: 1px solid #e1e1e1;
          border-radius: 10px;
        }
        .header { text-align: center; padding-bottom: 20px; }
        .button-container { text-align: center; margin: 30px 0; }
        .button {
          background-color: #4F46E5;
          color: white !important;
          padding: 12px 24px;
          text-decoration: none;
          border-radius: 5px;
          font-weight: bold;
          display: inline-block;
        }
        .footer { font-size: 12px; color: #888; text-align: center; margin-top: 30px; }
        .link-alt { word-break: break-all; font-size: 11px; color: #999; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h2>Welcome to KAIRO!</h2>
        </div>
        <p>Hi <strong>${safeUserName}</strong>,</p>
        <p>Thanks for signing up! Please confirm your email address to activate your account and get started.</p>
        
        <div class="button-container">
          <a href="${safeVerificationLink}" class="button">Verify Email Address</a>
        </div>
        
        <p>This link will <strong>expire in 24 hours</strong>. If you did not create an account, no further action is required.</p>
        
        <div class="footer">
          <p>&copy; ${new Date().getFullYear()} KAIRO AI Platform. All rights reserved.</p>
          <p class="link-alt">If the button doesn't work, copy and paste this link into your browser:<br>
          ${safeVerificationLink}</p>
        </div>
      </div>
    </body>
    </html>
    `,
  });
};

// Send OTP email
const sendOTPEmail = async (to, otp, userName = 'User') => {
  const safeUserName = escapeHtml(userName);
  const safeOtp = escapeHtml(otp);
  const transporter = createTransporter();

  if (!transporter) {
    return handleMissingTransporter();
  }

  return safeSendMail(transporter, {
    from: getFromHeader(),
    to,
    subject: 'Your Password Reset Code - KAIRO',
    html: `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        .container { font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e1e1e1; border-radius: 10px; }
        .header { text-align: center; color: #4F46E5; }
        .otp-box { 
          background-color: #f3f4f6; 
          border: 2px dashed #4F46E5; 
          border-radius: 8px; 
          padding: 20px; 
          text-align: center; 
          margin: 20px 0;
          font-size: 32px;
          font-weight: bold;
          letter-spacing: 5px;
          color: #111827;
        }
        .footer { font-size: 12px; color: #888; text-align: center; margin-top: 30px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>Password Reset Request</h1>
        </div>
        <h4>Hi <strong>${safeUserName}</strong>,</h4>
        <p>You requested to reset your password. This code is valid for <strong>5 minutes</strong>.</p>
        
        <div class="otp-box">
          ${safeOtp}
        </div>
        
        <p>If you did not request this, please ignore this email or contact support if you have concerns.</p>
        
        <div class="footer">
          <p>&copy; ${new Date().getFullYear()} KAIRO AI Platform. All rights reserved.</p>
        </div>
      </div>
    </body>
    </html>
    `,
  });
};

// Send password reset link email
const sendResetLinkEmail = async (to, token, userName = 'User') => {
  const resetLink = `${getFrontendUrl()}/reset-password?token=${encodeURIComponent(token)}`;
  const safeUserName = escapeHtml(userName);
  const safeResetLink = escapeHtml(resetLink);
  const transporter = createTransporter();

  if (!transporter) {
    return handleMissingTransporter();
  }

  return safeSendMail(transporter, {
    from: getFromHeader(),
    to,
    subject: 'Reset your password - KAIRO',
    html: `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        .container {
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
          line-height: 1.6;
          color: #333;
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
          border: 1px solid #e1e1e1;
          border-radius: 10px;
        }
        .header { text-align: center; padding-bottom: 20px; }
        .button-container { text-align: center; margin: 30px 0; }
        .button {
          background-color: #4F46E5;
          color: white !important;
          padding: 12px 24px;
          text-decoration: none;
          border-radius: 5px;
          font-weight: bold;
          display: inline-block;
        }
        .footer { font-size: 12px; color: #888; text-align: center; margin-top: 30px; }
        .link-alt { word-break: break-all; font-size: 11px; color: #999; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h2 style="color: #4F46E5;">Password Reset Request</h2>
        </div>
        <p>Hello <strong>${safeUserName}</strong>,</p>
        <p>We received a request to reset the password for your account. Click the button below to choose a new password:</p>
        
        <div class="button-container">
          <a href="${safeResetLink}" class="button">Reset Password</a>
        </div>
        
        <p>This secure link will <strong>expire in 15 minutes</strong>. If you did not make this request, your password will remain secure and you can safely ignore this message.</p>
        
        <div class="footer">
          <p>&copy; ${new Date().getFullYear()} KAIRO AI Platform. All rights reserved.</p>
          <p class="link-alt">Trouble with the button? Copy and paste this URL into your browser:<br>
          ${safeResetLink}</p>
        </div>
      </div>
    </body>
    </html>
    `,
  });
};

// Send password reset success alert
const sendPasswordResetSuccessEmail = async (to, userName = 'User') => {
  const safeUserName = escapeHtml(userName);
  const transporter = createTransporter();

  if (!transporter) {
    return handleMissingTransporter();
  }

  return safeSendMail(transporter, {
    from: getFromHeader(),
    to,
    subject: 'Security Notice: Password Changed Successfully - KAIRO',
    html: `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        .container {
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
          line-height: 1.6;
          color: #333;
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
          border: 1px solid #e1e1e1;
          border-radius: 10px;
        }
        .header { text-align: center; padding-bottom: 20px; color: #10B981; }
        .footer { font-size: 12px; color: #888; text-align: center; margin-top: 30px; }
        .warning-box {
          background-color: #FEF2F2;
          border-left: 4px solid #EF4444;
          padding: 15px;
          margin-top: 20px;
          border-radius: 4px;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h2>Password Updated Successfully</h2>
        </div>
        <p>Hello <strong>${safeUserName}</strong>,</p>
        <p>This is a confirmation notice that the password for your account has been successfully changed.</p>
        <p>You can now use your new password to log in to your dashboard.</p>
        
        <div class="warning-box">
          <strong style="color: #991B1B;">Didn't do this?</strong>
          <p style="margin: 5px 0 0 0; color: #7F1D1D; font-size: 14px;">
            If you did not make this change, please contact your System Administrator immediately to freeze your account.
          </p>
        </div>
        
        <div class="footer">
          <p>&copy; ${new Date().getFullYear()} KAIRO AI Platform. All rights reserved.</p>
        </div>
      </div>
    </body>
    </html>
    `,
  });
};

// Send passwordless sign-in link email
const sendEmailLoginLink = async (to, token, otp, userName = 'Developer') => {
  const loginLink = `${getFrontendUrl()}/email-login?token=${encodeURIComponent(token)}`;
  const safeUserName = escapeHtml(userName);
  const safeLoginLink = escapeHtml(loginLink);
  const safeOtp = escapeHtml(otp);
  const transporter = createTransporter();

  if (!transporter) {
    return handleMissingTransporter();
  }

  return safeSendMail(transporter, {
    from: getFromHeader(),
    to,
    subject: 'Your KAIRO sign-in link',
    html: `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Sign in to KAIRO</title>
      <style>
        body {
          margin: 0;
          padding: 32px 16px;
          background: #f4f5f7;
          color: #111827;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        }
        .card {
          width: 100%;
          max-width: 680px;
          margin: 0 auto;
          padding: 56px 48px 44px;
          box-sizing: border-box;
          border: 1px solid #e5e7eb;
          border-radius: 24px;
          background: #ffffff;
          text-align: center;
        }
        .brand {
          color: #111827;
          font-size: 28px;
          font-weight: 800;
          letter-spacing: -0.05em;
        }
        h1 {
          margin: 52px 0 16px;
          color: #111827;
          font-size: 36px;
          line-height: 1.15;
          letter-spacing: -0.04em;
        }
        p {
          margin: 0 auto;
          max-width: 520px;
          color: #667085;
          font-size: 17px;
          line-height: 1.6;
        }
        .otp-card {
          margin: 28px auto 0;
          padding: 18px 24px;
          max-width: 260px;
          border-radius: 16px;
          background: #f4f5f7;
        }
        .otp-label { color: #667085; font-size: 13px; }
        .otp-code {
          display: block;
          margin-top: 8px;
          color: #111827;
          font-size: 28px;
          font-weight: 800;
          letter-spacing: 0.18em;
        }
        .option-note { margin-top: 28px; font-size: 14px; }
        .button-wrap { margin: 18px 0 28px; }
        .button {
          display: inline-block;
          padding: 16px 32px;
          border-radius: 999px;
          color: #ffffff !important;
          background: #111111;
          font-size: 17px;
          font-weight: 700;
          text-decoration: none;
        }
        .expiry { color: #667085; font-size: 14px; }
        .footer {
          margin-top: 42px;
          padding-top: 24px;
          border-top: 1px solid #eef0f3;
          color: #98a2b3;
          font-size: 12px;
          line-height: 1.6;
        }
        .link-alt {
          display: block;
          margin-top: 12px;
          color: #98a2b3;
          font-size: 11px;
          word-break: break-all;
        }
        @media only screen and (max-width: 560px) {
          body { padding: 12px 8px; }
          .card { padding: 40px 22px 32px; border-radius: 18px; }
          h1 { margin-top: 40px; font-size: 30px; }
        }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="brand">KAIRO</div>
        <h1>Sign in to KAIRO</h1>
        <p>Hello <strong>${safeUserName}</strong>, choose either option below to sign in to KAIRO. Both options expire in 10 minutes.</p>
        <div class="otp-card">
          <span class="otp-label">Continue with OTP code</span>
          <strong class="otp-code">${safeOtp}</strong>
        </div>
        <p class="option-note">Or click the button to sign in automatically.</p>
        <div class="button-wrap">
          <a href="${safeLoginLink}" class="button">Sign in to KAIRO</a>
        </div>
        <p class="expiry">If you did not request this email, you can safely ignore it.</p>
        <div class="footer">
          <div>KAIRO AI · Secure workspace for autonomous workflows</div>
          <span class="link-alt">Trouble with the button? Copy and paste this URL into your browser:<br>${safeLoginLink}</span>
        </div>
      </div>
    </body>
    </html>
    `,
  });
};

module.exports = {
  sendVerificationEmail,
  sendOTPEmail,
  sendResetLinkEmail,
  sendPasswordResetSuccessEmail,
  sendEmailLoginLink,
};
