const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const db = require("../db");
const fs = require("fs");
const path = require("path");
const { sendOtpEmail } = require("../utils/sendEmail");

const ALLOWED_STATUSES = ["active", "inactive"];
const OTP_EXPIRY_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;
const USER_PUBLIC_FIELDS =
  "id, name, email, phone, status, user_profile, created_at, updated_at";

const removeUploadedFile = (filename) => {
  if (!filename) return;
  const filePath = path.join(__dirname, "../uploads", filename);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
};

// REGISTER
exports.register = async (req, res) => {
  try {
    const { name, email, phone, status, password } = req.body || {};

    if (!name || !name.trim() || !email || !email.trim() || !password) {
      if (req.file) removeUploadedFile(req.file.filename);
      return res.status(400).json({
        message: "name, email and password are required",
      });
    }

    const userStatus =
      status !== undefined && status !== null && status !== ""
        ? status
        : "active";

    if (!ALLOWED_STATUSES.includes(userStatus)) {
      if (req.file) removeUploadedFile(req.file.filename);
      return res.status(400).json({
        message: "status must be either 'active' or 'inactive'",
      });
    }

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const normalizedPhone =
      phone !== undefined && phone !== null && String(phone).trim() !== ""
        ? String(phone).trim()
        : null;

    // check existing user
    const [existingUser] = await db.query(
      "SELECT id FROM users WHERE email = ?",
      [trimmedEmail]
    );

    if (existingUser.length > 0) {
      if (req.file) removeUploadedFile(req.file.filename);
      return res.status(400).json({
        message: "User already exists",
      });
    }

    // hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const user_profile = req.file ? req.file.filename : "";

    // insert user
    const [result] = await db.query(
      "INSERT INTO users (name, email, phone, status, password, user_profile) VALUES (?, ?, ?, ?, ?, ?)",
      [
        trimmedName,
        trimmedEmail,
        normalizedPhone,
        userStatus,
        hashedPassword,
        user_profile,
      ]
    );

    const [createdUsers] = await db.query(
      `SELECT ${USER_PUBLIC_FIELDS} FROM users WHERE id = ?`,
      [result.insertId]
    );

    res.status(201).json({
      message: "Register successful",
      user: createdUsers[0],
    });
  } catch (error) {
    if (req.file) removeUploadedFile(req.file.filename);
    res.status(500).json({
      message: error.message,
    });
  }
};

// LOGIN
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (!email || !email.trim() || !password) {
      return res.status(400).json({
        message: "email and password are required",
      });
    }

    const [users] = await db.query("SELECT * FROM users WHERE email = ?", [
      email.trim(),
    ]);

    if (users.length === 0) {
      return res.status(400).json({
        message: "Invalid email or password",
      });
    }

    const user = users[0];

    // compare password
    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      return res.status(400).json({
        message: "Invalid email or password",
      });
    }

    // block inactive accounts
    if (user.status === "inactive") {
      return res.status(403).json({
        message: "Account is inactive. Please contact administrator.",
      });
    }

    // create token
    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        status: user.status,
      },
      process.env.JWT_SECRET || "school_management_secret_key",
      {
        expiresIn: "7d",
      }
    );

    res.status(200).json({
      message: "Login successful",
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        status: user.status,
        user_profile: user.user_profile,
        created_at: user.created_at,
        updated_at: user.updated_at,
      },
    });
  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};

// GET ALL AUTH USERS
exports.getAllUsers = async (req, res) => {
  try {
    const [users] = await db.query(
      `SELECT ${USER_PUBLIC_FIELDS} FROM users`
    );

    res.status(200).json({
      success: true,
      count: users.length,
      data: users,
    });
  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};

// GET USER BY ID
exports.getUserById = async (req, res) => {
  try {
    const { id } = req.params;
    const [users] = await db.query(
      `SELECT ${USER_PUBLIC_FIELDS} FROM users WHERE id = ?`,
      [id]
    );

    if (users.length === 0) {
      return res.status(404).json({ message: "User not found" });
    }

    res.status(200).json({
      success: true,
      data: users[0],
    });
  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};

// PROFILE
exports.profile = async (req, res) => {
  try {
    const [users] = await db.query(
      `SELECT ${USER_PUBLIC_FIELDS} FROM users WHERE id = ?`,
      [req.user.id]
    );

    if (users.length === 0) {
      return res.status(404).json({ message: "User not found" });
    }

    res.status(200).json(users[0]);
  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};

// UPDATE PROFILE (Self)
exports.updateProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const { name, email, phone, password } = req.body || {};

    // Check if user exists
    const [users] = await db.query("SELECT * FROM users WHERE id = ?", [userId]);
    if (users.length === 0) {
      if (req.file) removeUploadedFile(req.file.filename);
      return res.status(404).json({ message: "User not found" });
    }

    const user = users[0];

    const updatedName =
      name !== undefined ? String(name).trim() : user.name;
    const updatedEmail =
      email !== undefined ? String(email).trim() : user.email;
    const updatedPhone =
      phone !== undefined
        ? phone === null || String(phone).trim() === ""
          ? null
          : String(phone).trim()
        : user.phone;

    if (!updatedName || !updatedEmail) {
      if (req.file) removeUploadedFile(req.file.filename);
      return res.status(400).json({
        message: "name and email cannot be empty",
      });
    }

    // Check email uniqueness if email is changing
    if (updatedEmail !== user.email) {
      const [existingUser] = await db.query(
        "SELECT id FROM users WHERE email = ? AND id != ?",
        [updatedEmail, userId]
      );
      if (existingUser.length > 0) {
        if (req.file) removeUploadedFile(req.file.filename);
        return res.status(400).json({ message: "Email already in use" });
      }
    }

    let updatedPassword = user.password;
    if (password) {
      const salt = await bcrypt.genSalt(10);
      updatedPassword = await bcrypt.hash(password, salt);
    }

    const oldImg = user.user_profile;
    let updatedUserProfile = oldImg;
    let shouldDeleteOldImg = false;

    if (req.file) {
      updatedUserProfile = req.file.filename;
      shouldDeleteOldImg = true;
    } else if (
      req.body &&
      (req.body.user_profile === null ||
        req.body.user_profile === "null" ||
        req.body.user_profile === "")
    ) {
      updatedUserProfile = "";
      shouldDeleteOldImg = true;
    }

    await db.query(
      "UPDATE users SET name = ?, email = ?, phone = ?, password = ?, user_profile = ? WHERE id = ?",
      [
        updatedName,
        updatedEmail,
        updatedPhone,
        updatedPassword,
        updatedUserProfile,
        userId,
      ]
    );

    if (shouldDeleteOldImg && oldImg) {
      removeUploadedFile(oldImg);
    }

    const [updatedUsers] = await db.query(
      `SELECT ${USER_PUBLIC_FIELDS} FROM users WHERE id = ?`,
      [userId]
    );

    res.status(200).json({
      message: "Profile updated successfully",
      user: updatedUsers[0],
    });
  } catch (error) {
    if (req.file) removeUploadedFile(req.file.filename);
    res.status(500).json({ message: error.message });
  }
};

// UPDATE USER BY ID
exports.updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, phone, status, password } = req.body || {};

    // Check if user exists
    const [users] = await db.query("SELECT * FROM users WHERE id = ?", [id]);
    if (users.length === 0) {
      if (req.file) removeUploadedFile(req.file.filename);
      return res.status(404).json({ message: "User not found" });
    }

    const user = users[0];

    if (status !== undefined && !ALLOWED_STATUSES.includes(status)) {
      if (req.file) removeUploadedFile(req.file.filename);
      return res.status(400).json({
        message: "status must be either 'active' or 'inactive'",
      });
    }

    const updatedName =
      name !== undefined ? String(name).trim() : user.name;
    const updatedEmail =
      email !== undefined ? String(email).trim() : user.email;
    const updatedPhone =
      phone !== undefined
        ? phone === null || String(phone).trim() === ""
          ? null
          : String(phone).trim()
        : user.phone;
    const updatedStatus = status !== undefined ? status : user.status;

    if (!updatedName || !updatedEmail) {
      if (req.file) removeUploadedFile(req.file.filename);
      return res.status(400).json({
        message: "name and email cannot be empty",
      });
    }

    // Check email uniqueness if email is changing
    if (updatedEmail !== user.email) {
      const [existingUser] = await db.query(
        "SELECT id FROM users WHERE email = ? AND id != ?",
        [updatedEmail, id]
      );
      if (existingUser.length > 0) {
        if (req.file) removeUploadedFile(req.file.filename);
        return res.status(400).json({ message: "Email already in use" });
      }
    }

    let updatedPassword = user.password;
    if (password) {
      const salt = await bcrypt.genSalt(10);
      updatedPassword = await bcrypt.hash(password, salt);
    }

    const oldImg = user.user_profile;
    let updatedUserProfile = oldImg;
    let shouldDeleteOldImg = false;

    if (req.file) {
      updatedUserProfile = req.file.filename;
      shouldDeleteOldImg = true;
    } else if (
      req.body &&
      (req.body.user_profile === null ||
        req.body.user_profile === "null" ||
        req.body.user_profile === "")
    ) {
      updatedUserProfile = "";
      shouldDeleteOldImg = true;
    }

    await db.query(
      "UPDATE users SET name = ?, email = ?, phone = ?, status = ?, password = ?, user_profile = ? WHERE id = ?",
      [
        updatedName,
        updatedEmail,
        updatedPhone,
        updatedStatus,
        updatedPassword,
        updatedUserProfile,
        id,
      ]
    );

    if (shouldDeleteOldImg && oldImg) {
      removeUploadedFile(oldImg);
    }

    const [updatedUsers] = await db.query(
      `SELECT ${USER_PUBLIC_FIELDS} FROM users WHERE id = ?`,
      [id]
    );

    res.status(200).json({
      message: "User updated successfully",
      user: updatedUsers[0],
    });
  } catch (error) {
    if (req.file) removeUploadedFile(req.file.filename);
    res.status(500).json({ message: error.message });
  }
};

// DELETE USER BY ID
exports.deleteUser = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if user exists
    const [users] = await db.query("SELECT * FROM users WHERE id = ?", [id]);
    if (users.length === 0) {
      return res.status(404).json({ message: "User not found" });
    }

    const user = users[0];
    await db.query("DELETE FROM users WHERE id = ?", [id]);

    if (user.user_profile) {
      removeUploadedFile(user.user_profile);
    }

    res.status(200).json({
      message: "User deleted successfully",
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// GET ROLE PERMISSIONS
exports.getRolePermissions = async (req, res) => {
  try {
    const [rows] = await db.query("SELECT * FROM role_permissions");
    // Group permissions by role
    const roleMap = {
      admin: [],
      teacher: [],
      student: []
    };
    rows.forEach(row => {
      if (!roleMap[row.role]) {
        roleMap[row.role] = [];
      }
      roleMap[row.role].push(row.permission);
    });
    res.status(200).json({
      success: true,
      data: roleMap
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// UPDATE ROLE PERMISSIONS
exports.updateRolePermissions = async (req, res) => {
  try {
    const { role, permissions } = req.body;
    if (!role || !Array.isArray(permissions)) {
      return res.status(400).json({
        success: false,
        message: "role and permissions array are required"
      });
    }

    // Start database connection from pool for transaction
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();

      // Delete existing permissions for this role
      await conn.query("DELETE FROM role_permissions WHERE role = ?", [role]);

      // Insert new permissions if there are any
      if (permissions.length > 0) {
        const values = permissions.map(p => [role, p]);
        await conn.query("INSERT INTO role_permissions (role, permission) VALUES ?", [values]);
      }

      await conn.commit();
      res.status(200).json({
        success: true,
        message: `Permissions updated successfully for role ${role}`
      });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// FORGOT PASSWORD (Send OTP to email)
exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body || {};

    if (!email || !String(email).trim()) {
      return res.status(400).json({
        success: false,
        message: "email is required",
      });
    }

    const trimmedEmail = String(email).trim();

    const [users] = await db.query(
      "SELECT id, name, email, status FROM users WHERE email = ?",
      [trimmedEmail]
    );

    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found with this email",
      });
    }

    const user = users[0];

    if (user.status === "inactive") {
      return res.status(403).json({
        success: false,
        message: "Account is inactive. Please contact administrator.",
      });
    }

    // Generate 6-digit OTP and hash it before storing
    const otp = crypto.randomInt(100000, 1000000).toString();
    const salt = await bcrypt.genSalt(10);
    const otpHash = await bcrypt.hash(otp, salt);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000);

    // Replace any previous OTP for this user
    await db.query("DELETE FROM password_reset_otps WHERE user_id = ?", [
      user.id,
    ]);

    await db.query(
      "INSERT INTO password_reset_otps (user_id, otp_hash, expires_at, is_verified, attempts, created_at) VALUES (?, ?, ?, 0, 0, ?)",
      [user.id, otpHash, expiresAt, now]
    );

    const emailResult = await sendOtpEmail({
      to: user.email,
      name: user.name,
      otp,
      expiresInMinutes: OTP_EXPIRY_MINUTES,
    });

    const response = {
      success: true,
      message: emailResult.sent
        ? "OTP sent to your email successfully"
        : "OTP generated (SMTP not configured; check server console)",
      expiresInMinutes: OTP_EXPIRY_MINUTES,
    };

    if (!emailResult.sent && process.env.NODE_ENV !== "production") {
      response.dev_otp = otp;
    }

    res.status(200).json(response);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// VERIFY OTP
exports.verifyOtp = async (req, res) => {
  try {
    const { email, otp } = req.body || {};

    if (!email || !String(email).trim() || otp === undefined || otp === null || String(otp).trim() === "") {
      return res.status(400).json({
        success: false,
        message: "email and otp are required",
      });
    }

    const trimmedEmail = String(email).trim();
    const otpStr = String(otp).trim();

    if (!/^\d{6}$/.test(otpStr)) {
      return res.status(400).json({
        success: false,
        message: "OTP must be a 6-digit code",
      });
    }

    const [users] = await db.query(
      "SELECT id, email FROM users WHERE email = ?",
      [trimmedEmail]
    );

    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found with this email",
      });
    }

    const user = users[0];

    const [otpRows] = await db.query(
      "SELECT * FROM password_reset_otps WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
      [user.id]
    );

    if (otpRows.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No OTP request found. Please request a new OTP.",
      });
    }

    const record = otpRows[0];

    if (record.is_verified) {
      return res.status(400).json({
        success: false,
        message: "OTP already verified. Please reset your password.",
      });
    }

    if (new Date(record.expires_at).getTime() < Date.now()) {
      await db.query("DELETE FROM password_reset_otps WHERE id = ?", [
        record.id,
      ]);
      return res.status(400).json({
        success: false,
        message: "OTP has expired. Please request a new OTP.",
      });
    }

    if (record.attempts >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({
        success: false,
        message: "Maximum OTP attempts exceeded. Please request a new OTP.",
      });
    }

    const isMatch = await bcrypt.compare(otpStr, record.otp_hash);

    if (!isMatch) {
      const nextAttempts = record.attempts + 1;
      await db.query(
        "UPDATE password_reset_otps SET attempts = ? WHERE id = ?",
        [nextAttempts, record.id]
      );
      return res.status(400).json({
        success: false,
        message: "Invalid OTP",
        remainingAttempts: Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts),
      });
    }

    await db.query(
      "UPDATE password_reset_otps SET is_verified = 1 WHERE id = ?",
      [record.id]
    );

    res.status(200).json({
      success: true,
      message: "OTP verified successfully. You can now reset your password.",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// RESET PASSWORD
exports.resetPassword = async (req, res) => {
  try {
    const { email, newPassword, confirmPassword } = req.body || {};

    if (!email || !String(email).trim() || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "email and newPassword are required",
      });
    }

    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "newPassword and confirmPassword do not match",
      });
    }

    if (String(newPassword).length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters long",
      });
    }

    const trimmedEmail = String(email).trim();

    const [users] = await db.query(
      "SELECT id, email FROM users WHERE email = ?",
      [trimmedEmail]
    );

    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found with this email",
      });
    }

    const user = users[0];

    const [otpRows] = await db.query(
      "SELECT * FROM password_reset_otps WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
      [user.id]
    );

    if (otpRows.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No OTP request found. Please verify OTP first.",
      });
    }

    const record = otpRows[0];

    if (!record.is_verified) {
      return res.status(400).json({
        success: false,
        message: "OTP is not verified. Please verify OTP first.",
      });
    }

    if (new Date(record.expires_at).getTime() < Date.now()) {
      await db.query("DELETE FROM password_reset_otps WHERE user_id = ?", [
        user.id,
      ]);
      return res.status(400).json({
        success: false,
        message: "OTP has expired. Please request a new OTP.",
      });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query("UPDATE users SET password = ? WHERE id = ?", [
        hashedPassword,
        user.id,
      ]);
      await conn.query("DELETE FROM password_reset_otps WHERE user_id = ?", [
        user.id,
      ]);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    res.status(200).json({
      success: true,
      message: "Password reset successfully. Please login with your new password.",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};