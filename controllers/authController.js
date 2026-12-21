const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("../db");
const fs = require("fs");
const path = require("path");

const ALLOWED_STATUSES = ["active", "inactive"];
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