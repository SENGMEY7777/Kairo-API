'use strict';

const path = require('path');

/**
 * Generates deterministic production file content for scaffold fallbacks.
 * The planner engine calls this module without owning template details.
 */
const generateDynamicProductionCode = (filePath, goalPrompt = '', projectRoot = '') => {
    const fileName = path.basename(filePath);
    const lowerPath = filePath.toLowerCase();
    const goalLower = String(goalPrompt || '').toLowerCase();
    const isCoffee = lowerPath.includes('coffee') || (projectRoot && projectRoot.toLowerCase().includes('coffee')) || goalLower.includes('coffee');
    const isSchool = lowerPath.includes('school') || lowerPath.includes('student') || (projectRoot && /school|student/i.test(projectRoot)) || /school|student/i.test(goalLower);
    const usesJsonStorage = !/\bmysql2?\b/i.test(goalLower) && (/\bjson\s+file\s+storage\b|\bno\s+external\s+database\b|\bstorage\.js\b|data\/[^\s]+\.json/i.test(goalLower));
    const configFolder = /\bconfigs\b/i.test(goalPrompt) && !/\bsrc\/config\b/i.test(goalPrompt) ? 'configs' : 'config';
    const hasSrcLayout = /\bsrc\//i.test(goalPrompt) || lowerPath.includes('/src/');
    const entryFile = /\bserver\.js\b/i.test(goalPrompt) && !/\bapp\.js\s*\(entry\)/i.test(goalPrompt)
        ? 'server.js'
        : 'app.js';
    const entityName = fileName.replace(/(?:controller|service|model|routes?|validator|schema)\.js$/i, '').replace(/\.[^.]+$/, '');
    const capitalizedEntity = entityName ? entityName.charAt(0).toUpperCase() + entityName.slice(1) : 'Item';
    const tableName = entityName ? `${entityName.toLowerCase()}s` : 'items';

    if (fileName.toLowerCase() === '.gitignore') {
        return `node_modules/\n.env\n*.log\n.DS_Store\n`;
    }

    if (lowerPath.endsWith('.sql')) {
        if (lowerPath.includes('seed')) {
            if (isSchool) {
                return `-- ${fileName}
-- Database Seeds for Highly Secure School Management System
USE school_db;

INSERT INTO users (name, email, password, role, status) VALUES
('Principal Admin', 'admin@school.edu', '$2a$10$wT5Y17c5bC5.Y6Y9nZ8aI.LgqE9ZgQe9ZgQe9ZgQe9uY123456789', 'admin', 'active'),
('Professor Alan Turing', 'turing@school.edu', '$2a$10$wT5Y17c5bC5.Y6Y9nZ8aI.LgqE9ZgQe9ZgQe9ZgQe9uY123456789', 'teacher', 'active'),
('Alice Smith', 'alice@school.edu', '$2a$10$wT5Y17c5bC5.Y6Y9nZ8aI.LgqE9ZgQe9ZgQe9ZgQe9uY123456789', 'student', 'active'),
('Bob Jones', 'bob@school.edu', '$2a$10$wT5Y17c5bC5.Y6Y9nZ8aI.LgqE9ZgQe9ZgQe9ZgQe9uY123456789', 'student', 'active'),
('Martha Smith', 'martha@parents.com', '$2a$10$wT5Y17c5bC5.Y6Y9nZ8aI.LgqE9ZgQe9ZgQe9ZgQe9uY123456789', 'parent', 'active');

INSERT INTO teachers (user_id, employee_id, first_name, last_name, department, qualification, phone) VALUES
(2, 'EMP-1001', 'Alan', 'Turing', 'Computer Science', 'Ph.D. in Mathematics', '+1-555-0199');

INSERT INTO students (user_id, student_id_number, first_name, last_name, dob, gender, grade_level, emergency_contact) VALUES
(3, 'STD-2024-001', 'Alice', 'Smith', '2006-05-14', 'female', 'Grade 12', '+1-555-0101'),
(4, 'STD-2024-002', 'Bob', 'Jones', '2006-09-22', 'male', 'Grade 12', '+1-555-0102');

INSERT INTO courses (course_code, title, description, credits, teacher_id) VALUES
('CS101', 'Introduction to Computer Science', 'Foundations of programming and algorithms', 4, 1),
('MATH201', 'Discrete Mathematics', 'Logic and discrete structures', 3, 1);

INSERT INTO enrollments (student_id, course_id, enrollment_date, status) VALUES
(1, 1, '2024-09-01', 'enrolled'),
(2, 1, '2024-09-01', 'enrolled');

INSERT INTO attendance (student_id, course_id, date, status, remarks) VALUES
(1, 1, '2024-11-01', 'present', 'On time'),
(2, 1, '2024-11-01', 'present', 'On time');

INSERT INTO grades (student_id, course_id, exam_type, score, max_score, grade_letter) VALUES
(1, 1, 'midterm', 95.50, 100.00, 'A'),
(2, 1, 'midterm', 88.00, 100.00, 'B+');
`;
            }
            if (isCoffee) {
                return `-- ${fileName}
-- Coffee Shop & POS Database Seeds
USE coffee_shop_db;

INSERT INTO users (name, email, password, role, status) VALUES
('System Admin', 'admin@coffeeshop.com', '$2a$10$X7vQe9ZgQe9ZgQe9ZgQe9uY1234567890abcdefghijklmnopqrstu', 'admin', 'active'),
('Head Barista', 'barista@coffeeshop.com', '$2a$10$X7vQe9ZgQe9ZgQe9ZgQe9uY1234567890abcdefghijklmnopqrstu', 'barista', 'active'),
('John Doe', 'customer@gmail.com', '$2a$10$X7vQe9ZgQe9ZgQe9ZgQe9uY1234567890abcdefghijklmnopqrstu', 'customer', 'active');

INSERT INTO categories (name, slug, description) VALUES
('Espresso Drinks', 'espresso-drinks', 'Rich and bold espresso based coffees'),
('Teas & Others', 'teas-others', 'Refreshing teas and non-coffee beverages');

INSERT INTO coffee_items (name, slug, category_id, base_price, size_options, sweetness_levels, ice_levels, is_available) VALUES
('Caffe Latte', 'caffe-latte', 1, 3.50, '["Small", "Medium", "Large"]', '["0%", "50%", "100%"]', '["Normal", "Less Ice", "No Ice"]', TRUE),
('Cappuccino', 'cappuccino', 1, 3.75, '["Small", "Medium"]', '["0%", "50%", "100%"]', '["Normal", "Less Ice"]', TRUE);

INSERT INTO inventory (ingredient_name, current_stock, unit, alert_threshold) VALUES
('Coffee Beans', 5000.00, 'grams', 500.00),
('Milk', 20000.00, 'ml', 2000.00),
('Sugar Syrup', 5000.00, 'ml', 500.00);
`;
            }
            return `-- ${fileName}
-- Database Seeds
USE ecommerce_db;

INSERT INTO users (id, name, email, password, role, created_at) VALUES
('usr_01', 'Admin User', 'admin@kairo.com', '$2b$10$epRswT6CsFzZ1Q4g1O7lE.mJb/f0rQ.27g.OaJ5f0g6fK2L8L9vXe', 'admin', NOW()),
('usr_02', 'Customer One', 'customer@kairo.com', '$2b$10$epRswT6CsFzZ1Q4g1O7lE.mJb/f0rQ.27g.OaJ5f0g6fK2L8L9vXe', 'customer', NOW());

INSERT INTO categories (id, name, slug, description, created_at) VALUES
('cat_01', 'Electronics', 'electronics', 'Gadgets and electronic equipment', NOW()),
('cat_02', 'Fashion', 'fashion', 'Apparel, accessories, and shoes', NOW());

INSERT INTO products (id, name, slug, description, price, stock, category_id, created_at) VALUES
('prd_01', 'Pro Laptop 16', 'pro-laptop-16', 'High performance workstation laptop', 1899.99, 25, 'cat_01', NOW()),
('prd_02', 'Wireless Headphones', 'wireless-headphones', 'Crisp audio with active noise cancellation', 299.99, 60, 'cat_01', NOW()),
('prd_03', 'Classic Cotton T-Shirt', 'classic-cotton-tshirt', '100% organic cotton comfort fit', 29.99, 150, 'cat_02', NOW());
`;
        }
        if (isCoffee) {
            return `-- ${fileName}
-- Database Schema for ${projectRoot || 'Coffee-Shop-API'}
CREATE DATABASE IF NOT EXISTS coffee_shop_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE coffee_shop_db;

DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS inventory;
DROP TABLE IF EXISTS coffee_items;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS users;

CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  role ENUM('admin', 'barista', 'customer') DEFAULT 'customer',
  status ENUM('active', 'inactive', 'suspended') DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  slug VARCHAR(100) NOT NULL UNIQUE,
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE coffee_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  slug VARCHAR(150) NOT NULL UNIQUE,
  category_id INT NOT NULL,
  base_price DECIMAL(10,2) NOT NULL,
  size_options JSON NOT NULL,
  sweetness_levels JSON NOT NULL,
  ice_levels JSON NOT NULL,
  is_available BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE inventory (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ingredient_name VARCHAR(100) NOT NULL UNIQUE,
  current_stock DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  unit VARCHAR(50) NOT NULL,
  alert_threshold DECIMAL(10,2) NOT NULL DEFAULT 10.00,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_number VARCHAR(50) NOT NULL UNIQUE,
  user_id INT NOT NULL,
  barista_id INT DEFAULT NULL,
  total_amount DECIMAL(10,2) NOT NULL,
  discount_amount DECIMAL(10,2) DEFAULT 0.00,
  status ENUM('pending', 'brewing', 'ready', 'completed', 'cancelled') DEFAULT 'pending',
  payment_status ENUM('unpaid', 'paid', 'refunded') DEFAULT 'unpaid',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (barista_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE order_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  coffee_id INT NOT NULL,
  quantity INT NOT NULL,
  unit_price DECIMAL(10,2) NOT NULL,
  customization_json JSON,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (coffee_id) REFERENCES coffee_items(id)
) ENGINE=InnoDB;

CREATE TABLE payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL UNIQUE,
  payment_method ENUM('cash', 'card', 'khqr') NOT NULL,
  transaction_ref VARCHAR(150) DEFAULT NULL,
  amount DECIMAL(10,2) NOT NULL,
  status ENUM('pending', 'successful', 'failed') DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB;
`;
        }
        return `-- \${fileName}
-- Database Schema for \${projectRoot || 'E-Commerce-API'}
CREATE DATABASE IF NOT EXISTS ecommerce_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE ecommerce_db;

CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    email VARCHAR(191) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    role ENUM('admin', 'customer') DEFAULT 'customer',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS categories (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    slug VARCHAR(191) NOT NULL UNIQUE,
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS products (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(191) NOT NULL UNIQUE,
    description TEXT,
    price DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    stock INT NOT NULL DEFAULT 0,
    category_id VARCHAR(64),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_products_category (category_id),
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS carts (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_carts_user (user_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS cart_items (
    id VARCHAR(64) PRIMARY KEY,
    cart_id VARCHAR(64) NOT NULL,
    product_id VARCHAR(64) NOT NULL,
    quantity INT NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_cart_items_cart (cart_id),
    FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orders (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    total_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    status ENUM('pending', 'paid', 'shipped', 'completed', 'cancelled') DEFAULT 'pending',
    shipping_address TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_orders_user (user_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS order_items (
    id VARCHAR(64) PRIMARY KEY,
    order_id VARCHAR(64) NOT NULL,
    product_id VARCHAR(64) NOT NULL,
    quantity INT NOT NULL DEFAULT 1,
    price DECIMAL(10, 2) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_order_items_order (order_id),
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payments (
    id VARCHAR(64) PRIMARY KEY,
    order_id VARCHAR(64) NOT NULL,
    payment_method VARCHAR(64) NOT NULL,
    status ENUM('pending', 'succeeded', 'failed') DEFAULT 'pending',
    transaction_id VARCHAR(191),
    amount DECIMAL(10, 2) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_payments_order (order_id),
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB;
`;
    }

    if (lowerPath.endsWith('.env') || lowerPath.endsWith('.example')) {
        return `# Environment Configuration for ${projectRoot || 'API'}
PORT=5001
NODE_ENV=development

# MySQL Database Configuration
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_NAME=${isSchool ? 'school_db' : (isCoffee ? 'coffee_shop_db' : 'ecommerce_db')}
DB_CONNECTION_LIMIT=10

# Security & Authentication
JWT_SECRET=ecommerce_production_secure_secret_key_2026_xyz
JWT_EXPIRES_IN=7d

# CORS
CORS_ORIGIN=*
`;
    }

    if (lowerPath.endsWith('package.json')) {
        const deps = usesJsonStorage
            ? `    "express": "^4.21.2",
    "dotenv": "^16.4.7",
    "jsonwebtoken": "^9.0.2",
    "bcryptjs": "^2.4.3",
    "cors": "^2.8.5",
    "helmet": "^8.0.0",
    "express-rate-limit": "^7.5.0",
    "hpp": "^0.2.3",
    "morgan": "^1.10.0",
    "uuid": "^11.1.0",
    "joi": "^17.13.3"`
            : `    "express": "^4.21.2",
    "mysql2": "^3.12.0",
    "dotenv": "^16.4.7",
    "jsonwebtoken": "^9.0.2",
    "bcryptjs": "^2.4.3",
    "cors": "^2.8.5",
    "helmet": "^8.0.0",
    "compression": "^1.7.5",
    "joi": "^17.13.3"`;
        return `{
  "name": "${(projectRoot || 'ecommerce-api').toLowerCase()}",
  "version": "1.0.0",
  "description": "Production-grade secure REST API",
  "main": "${entryFile}",
  "scripts": {
    "start": "node ${entryFile}",
    "dev": "nodemon ${entryFile}"
  },
  "dependencies": {
${deps}
  },
  "devDependencies": {
    "nodemon": "^3.1.9"
  }
}
`;
    }

    if (lowerPath.endsWith('storage.js')) {
        return `const fs = require('fs/promises');
const path = require('path');

const DATA_DIR = path.resolve(__dirname, '../../data');
const writeQueues = new Map();

const getFilePath = (fileName) => path.join(DATA_DIR, fileName);

const readData = async (fileName) => {
    const filePath = getFilePath(fileName);
    try {
        const raw = await fs.readFile(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
        if (error.code === 'ENOENT') {
            await fs.mkdir(DATA_DIR, { recursive: true });
            await fs.writeFile(filePath, '[]\\n', 'utf8');
            return [];
        }
        throw error;
    }
};

const writeData = async (fileName, data) => {
    const prev = writeQueues.get(fileName) || Promise.resolve();
    const next = prev.then(async () => {
        const filePath = getFilePath(fileName);
        await fs.mkdir(DATA_DIR, { recursive: true });
        await fs.writeFile(filePath, JSON.stringify(data, null, 2) + '\\n', 'utf8');
    });
    writeQueues.set(fileName, next.catch(() => {}));
    return next;
};

module.exports = {
    DATA_DIR,
    readData,
    writeData,
};
`;
    }

    if (lowerPath.endsWith('db.js') || lowerPath.includes('configs/db')) {
        return `// MySQL Database Connection Pool
const mysql = require('mysql2/promise');
require('dotenv').config();

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'ecommerce_db',
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
    queueLimit: 0,
});

pool.getConnection()
    .then((conn) => {
        console.log('✅ Connected to MySQL database successfully');
        conn.release();
    })
    .catch((err) => {
        console.error('❌ MySQL connection failed:', err.message);
    });

module.exports = pool;
`;
    }

    if (lowerPath.endsWith('env.js') || lowerPath.includes('configs/env')) {
        return `// Environment Validation & Configuration Loader
require('dotenv').config();

const env = {
    port: Number(process.env.PORT) || 5001,
    nodeEnv: process.env.NODE_ENV || 'development',
    db: {
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT) || 3306,
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        name: process.env.DB_NAME || 'ecommerce_db',
    },
    jwt: {
        secret: process.env.JWT_SECRET || 'ecommerce_default_secret_key_replace_in_production',
        expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    },
    corsOrigin: process.env.CORS_ORIGIN || '*',
};

module.exports = env;
`;
    }

    if (lowerPath.includes('route') || lowerPath.includes('routes')) {
        if (fileName === 'index.js') {
            return `const express = require('express');
const router = express.Router();

const authRoutes = require('./authRoutes');
const productRoutes = require('./productRoutes');
const categoryRoutes = require('./categoryRoutes');
const cartRoutes = require('./cartRoutes');
const orderRoutes = require('./orderRoutes');
const paymentRoutes = require('./paymentRoutes');

router.use('/auth', authRoutes);
router.use('/products', productRoutes);
router.use('/categories', categoryRoutes);
router.use('/cart', cartRoutes);
router.use('/orders', orderRoutes);
router.use('/payments', paymentRoutes);

router.get('/health', (req, res) => {
    res.status(200).json({ status: 'UP', timestamp: new Date().toISOString() });
});

module.exports = router;
`;
        }

        return `const express = require('express');
const router = express.Router();
const ${entityName}Controller = require('../controllers/${entityName}Controller');

router.get('/', ${entityName}Controller.getAll);
router.get('/:id', ${entityName}Controller.getById);
router.post('/', ${entityName}Controller.create);
router.put('/:id', ${entityName}Controller.update);
router.delete('/:id', ${entityName}Controller.delete);

module.exports = router;
`;
    }

    if (lowerPath.includes('controller')) {
        const hasServicesDir = /\bservices?\//i.test(goalPrompt) && !/\bno\s+services\b/i.test(goalPrompt);
        if (entityName.toLowerCase() === 'auth') {
            if (!hasServicesDir) {
                return `const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const userModel = require('../models/userModel');
const env = require('../${configFolder}/env');

const register = async (req, res, next) => {
    try {
        const { name, email, password } = req.body;
        const existing = await userModel.findByEmail(email);
        if (existing) {
            return res.status(409).json({ success: false, message: 'Email is already registered' });
        }
        const passwordHash = await bcrypt.hash(password, 10);
        const user = await userModel.create({
            id: crypto.randomUUID(),
            name,
            email,
            passwordHash,
            role: 'customer',
        });
        const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, env.jwt.secret, {
            expiresIn: env.jwt.expiresIn,
        });
        return res.status(201).json({
            success: true,
            data: { user: { id: user.id, name: user.name, email: user.email, role: user.role }, token },
        });
    } catch (error) {
        return next(error);
    }
};

const login = async (req, res, next) => {
    try {
        const { email, password } = req.body;
        const user = await userModel.findByEmail(email);
        const hash = user?.passwordHash || user?.password;
        if (!user || !hash || !(await bcrypt.compare(password, hash))) {
            return res.status(401).json({ success: false, message: 'Invalid email or password' });
        }
        const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, env.jwt.secret, {
            expiresIn: env.jwt.expiresIn,
        });
        return res.status(200).json({
            success: true,
            data: { user: { id: user.id, name: user.name, email: user.email, role: user.role }, token },
        });
    } catch (error) {
        return next(error);
    }
};

const getProfile = async (req, res, next) => {
    try {
        const user = await userModel.findById(req.user?.id);
        return res.status(200).json({ success: true, data: user });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    register,
    login,
    getProfile,
};
`;
            }
            return `const authService = require('../services/authService');

const register = async (req, res, next) => {
    try {
        const result = await authService.register(req.body);
        return res.status(201).json({ success: true, message: 'User registered successfully', data: result });
    } catch (error) {
        return next(error);
    }
};

const login = async (req, res, next) => {
    try {
        const result = await authService.login(req.body);
        return res.status(200).json({ success: true, message: 'Login successful', data: result });
    } catch (error) {
        return next(error);
    }
};

const getProfile = async (req, res, next) => {
    try {
        const user = await authService.getProfile(req.user?.id);
        return res.status(200).json({ success: true, data: user });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    register,
    login,
    getProfile,
    getAll: async (req, res, next) => {
        try {
            const users = await authService.getAllUsers();
            return res.status(200).json({ success: true, data: users });
        } catch (error) {
            return next(error);
        }
    },
    getById: getProfile,
    create: register,
    update: async (req, res) => res.json({ success: true }),
    delete: async (req, res) => res.json({ success: true }),
};
`;
        }

        const targetLayerImport = hasServicesDir
            ? `../services/${entityName}Service`
            : `../models/${entityName}Model`;
        return `const ${hasServicesDir ? `${entityName}Service` : `${entityName}Model`} = require('${targetLayerImport}');

const getAll = async (req, res, next) => {
    try {
        const data = await ${hasServicesDir ? `${entityName}Service` : `${entityName}Model`}.findAll(req.query);
        return res.status(200).json({ success: true, count: data.length, data });
    } catch (error) {
        return next(error);
    }
};

const getById = async (req, res, next) => {
    try {
        const item = await ${hasServicesDir ? `${entityName}Service` : `${entityName}Model`}.findById(req.params.id);
        if (!item) {
            return res.status(404).json({ success: false, message: '${capitalizedEntity} not found' });
        }
        return res.status(200).json({ success: true, data: item });
    } catch (error) {
        return next(error);
    }
};

const create = async (req, res, next) => {
    try {
        const created = await ${hasServicesDir ? `${entityName}Service` : `${entityName}Model`}.create(req.body);
        return res.status(201).json({ success: true, message: '${capitalizedEntity} created successfully', data: created });
    } catch (error) {
        return next(error);
    }
};

const update = async (req, res, next) => {
    try {
        const updated = await ${hasServicesDir ? `${entityName}Service` : `${entityName}Model`}.update(req.params.id, req.body);
        return res.status(200).json({ success: true, message: '${capitalizedEntity} updated successfully', data: updated });
    } catch (error) {
        return next(error);
    }
};

const deleteItem = async (req, res, next) => {
    try {
        await ${hasServicesDir ? `${entityName}Service` : `${entityName}Model`}.delete(req.params.id);
        return res.status(200).json({ success: true, message: '${capitalizedEntity} deleted successfully' });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    getAll,
    getById,
    create,
    update,
    delete: deleteItem,
};
`;
    }

    if (lowerPath.includes('service')) {
        if (isCoffee && entityName.toLowerCase() === 'order') {
            return `const db = require('../configs/db');
const coffeeModel = require('../models/coffeeModel');
const orderModel = require('../models/orderModel');

const createOrder = async (userId, orderData) => {
  const { items, discount_amount = 0 } = orderData;
  const connection = await db.getConnection();
  
  try {
    await connection.beginTransaction();

    let calculatedTotal = 0;
    const verifiedItems = [];

    for (const item of items) {
      const coffee = await coffeeModel.findById(item.coffee_id);
      if (!coffee || !coffee.is_available) {
        const err = new Error(\`Coffee item ID \${item.coffee_id} not available\`);
        err.statusCode = 400;
        throw err;
      }
      const unitPrice = parseFloat(coffee.base_price);
      calculatedTotal += unitPrice * item.quantity;
      verifiedItems.push({
        coffee_id: coffee.id,
        quantity: item.quantity,
        unit_price: unitPrice,
        customization: item.customization || {}
      });
    }

    const finalAmount = Math.max(0, calculatedTotal - discount_amount);
    const orderNumber = \`ORD-\${Date.now()}-\${Math.floor(Math.random() * 1000)}\`;

    const orderId = await orderModel.createOrderTx(connection, {
      order_number: orderNumber,
      user_id: userId,
      total_amount: finalAmount,
      discount_amount
    }, verifiedItems);

    await connection.commit();
    return { orderId, orderNumber, total_amount: finalAmount, items: verifiedItems };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

const getOrderById = async (id) => {
  return await orderModel.findById(id);
};

const updateOrderStatus = async (id, status, baristaId) => {
  return await orderModel.updateStatus(id, status, baristaId);
};

module.exports = { createOrder, getOrderById, updateOrderStatus };
`;
        }

        if (isCoffee && entityName.toLowerCase() === 'inventory') {
            return `const inventoryModel = require('../models/inventoryModel');

const getInventory = async () => {
  return await inventoryModel.findAll();
};

const updateStock = async (id, currentStock) => {
  return await inventoryModel.updateStockDirect(id, currentStock);
};

module.exports = { getInventory, updateStock };
`;
        }

        if (isCoffee && entityName.toLowerCase() === 'payment') {
            return `const db = require('../configs/db');
const paymentModel = require('../models/paymentModel');

const processPayment = async (paymentData) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const paymentId = await paymentModel.createPaymentTx(connection, paymentData);
    await connection.commit();
    return { paymentId, status: paymentData.status };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

module.exports = { processPayment };
`;
        }

        if (entityName.toLowerCase() === 'auth') {
            return `const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const userModel = require('../models/userModel');
const env = require('../configs/env');

const register = async ({ name, email, password, role = 'customer' }) => {
    const existing = await userModel.findByEmail(email);
    if (existing) {
        const err = new Error('Email is already registered');
        err.status = 409;
        throw err;
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    const userId = 'usr_' + crypto.randomUUID().slice(0, 8);
    const user = await userModel.create({
        id: userId,
        name,
        email,
        password: hashedPassword,
        role,
    });
    const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, env.jwt.secret, {
        expiresIn: env.jwt.expiresIn,
    });
    return { user: { id: user.id, name: user.name, email: user.email, role: user.role }, token };
};

const login = async ({ email, password }) => {
    const user = await userModel.findByEmail(email);
    if (!user) {
        const err = new Error('Invalid email or password');
        err.status = 401;
        throw err;
    }
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
        const err = new Error('Invalid email or password');
        err.status = 401;
        throw err;
    }
    const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, env.jwt.secret, {
        expiresIn: env.jwt.expiresIn,
    });
    return { user: { id: user.id, name: user.name, email: user.email, role: user.role }, token };
};

const getProfile = async (id) => {
    return userModel.findById(id);
};

const getAllUsers = async () => {
    return userModel.findAll();
};

module.exports = {
    register,
    login,
    getProfile,
    getAllUsers,
};
`;
        }

        return `const crypto = require('crypto');
const ${entityName}Model = require('../models/${entityName}Model');

const findAll = async (filters) => {
    return ${entityName}Model.findAll(filters);
};

const findById = async (id) => {
    return ${entityName}Model.findById(id);
};

const create = async (payload) => {
    const id = '${entityName.slice(0, 3)}_' + crypto.randomUUID().slice(0, 8);
    return ${entityName}Model.create({ id, ...payload });
};

const update = async (id, payload) => {
    const existing = await ${entityName}Model.findById(id);
    if (!existing) {
        const error = new Error('${capitalizedEntity} not found');
        error.status = 404;
        throw error;
    }
    return ${entityName}Model.update(id, payload);
};

const deleteItem = async (id) => {
    return ${entityName}Model.delete(id);
};

module.exports = {
    findAll,
    findById,
    create,
    update,
    delete: deleteItem,
};
`;
    }

    if (lowerPath.includes('model')) {
        if (usesJsonStorage) {
            const jsonFile = `${entityName.toLowerCase() === 'category' ? 'categories' : `${entityName.toLowerCase()}s`}.json`;
            if (entityName.toLowerCase() === 'user') {
                return `const crypto = require('crypto');
const { readData, writeData } = require('../${configFolder}/storage');

const FILE_NAME = 'users.json';

const findByEmail = async (email) => {
    const users = await readData(FILE_NAME);
    return users.find((u) => String(u.email || '').toLowerCase() === String(email || '').toLowerCase()) || null;
};

const findById = async (id) => {
    const users = await readData(FILE_NAME);
    const user = users.find((u) => u.id === id);
    if (!user) return null;
    const { passwordHash, password, ...safeUser } = user;
    return safeUser;
};

const findAll = async () => {
    const users = await readData(FILE_NAME);
    return users.map(({ passwordHash, password, ...safeUser }) => safeUser);
};

const create = async (payload) => {
    const users = await readData(FILE_NAME);
    const newUser = {
        id: payload.id || crypto.randomUUID(),
        ...payload,
        createdAt: new Date().toISOString(),
    };
    users.push(newUser);
    await writeData(FILE_NAME, users);
    const { passwordHash, password, ...safeUser } = newUser;
    return safeUser;
};

module.exports = {
    findByEmail,
    findById,
    findAll,
    create,
};
`;
            }
            return `const crypto = require('crypto');
const { readData, writeData } = require('../${configFolder}/storage');

const FILE_NAME = '${jsonFile}';

const findAll = async () => readData(FILE_NAME);

const findById = async (id) => {
    const items = await readData(FILE_NAME);
    return items.find((item) => item.id === id) || null;
};

const create = async (payload) => {
    const items = await readData(FILE_NAME);
    const created = { id: payload.id || crypto.randomUUID(), ...payload, createdAt: new Date().toISOString() };
    items.push(created);
    await writeData(FILE_NAME, items);
    return created;
};

const update = async (id, payload) => {
    const items = await readData(FILE_NAME);
    const idx = items.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    items[idx] = { ...items[idx], ...payload, updatedAt: new Date().toISOString() };
    await writeData(FILE_NAME, items);
    return items[idx];
};

const deleteRecord = async (id) => {
    const items = await readData(FILE_NAME);
    const filtered = items.filter((item) => item.id !== id);
    if (filtered.length === items.length) return false;
    await writeData(FILE_NAME, filtered);
    return true;
};

module.exports = {
    findAll,
    findById,
    create,
    update,
    delete: deleteRecord,
};
`;
        }
        if (entityName.toLowerCase() === 'user') {
            return `const db = require('../configs/db');

const findByEmail = async (email) => {
    const [rows] = await db.execute('SELECT * FROM users WHERE email = ?', [email]);
    return rows[0] || null;
};

const findById = async (id) => {
    const [rows] = await db.execute('SELECT id, name, email, role, created_at FROM users WHERE id = ?', [id]);
    return rows[0] || null;
};

const findAll = async () => {
    const [rows] = await db.execute('SELECT id, name, email, role, created_at FROM users ORDER BY created_at DESC');
    return rows;
};

const create = async ({ id, name, email, password, role }) => {
    await db.execute(
        'INSERT INTO users (id, name, email, password, role) VALUES (?, ?, ?, ?, ?)',
        [id, name, email, password, role || 'customer']
    );
    return { id, name, email, role };
};

module.exports = {
    findByEmail,
    findById,
    findAll,
    create,
};
`;
        }

        return `const db = require('../configs/db');

const findAll = async (filters = {}) => {
    const [rows] = await db.execute('SELECT * FROM ${tableName} ORDER BY created_at DESC');
    return rows;
};

const findById = async (id) => {
    const [rows] = await db.execute('SELECT * FROM ${tableName} WHERE id = ?', [id]);
    return rows[0] || null;
};

const create = async (payload) => {
    const keys = Object.keys(payload);
    const values = Object.values(payload);
    const placeholders = keys.map(() => '?').join(', ');
    const sql = \`INSERT INTO ${tableName} (\${keys.join(', ')}) VALUES (\${placeholders})\`;
    await db.execute(sql, values);
    return payload;
};

const update = async (id, payload) => {
    const keys = Object.keys(payload);
    const values = Object.values(payload);
    const setClause = keys.map((key) => \`\${key} = ?\`).join(', ');
    const sql = \`UPDATE ${tableName} SET \${setClause} WHERE id = ?\`;
    await db.execute(sql, [...values, id]);
    return { id, ...payload };
};

const deleteRecord = async (id) => {
    const [result] = await db.execute('DELETE FROM ${tableName} WHERE id = ?', [id]);
    return result.affectedRows > 0;
};

module.exports = {
    findAll,
    findById,
    create,
    update,
    delete: deleteRecord,
};
`;
    }

    if (lowerPath.includes('middleware')) {
        if (lowerPath.includes('validat')) {
            return `const validate = (schemas = {}) => (req, res, next) => {
    const errors = [];
    for (const target of ['params', 'query', 'body']) {
        if (!schemas[target]) continue;
        const { error, value } = schemas[target].validate(req[target], {
            abortEarly: false,
            stripUnknown: true,
        });
        if (error) {
            errors.push(...error.details.map((d) => ({
                location: target,
                field: d.path.join('.'),
                message: d.message.replace(/"/g, ''),
            })));
        } else {
            req[target] = value;
        }
    }
    if (errors.length > 0) {
        return res.status(400).json({
            success: false,
            message: 'Validation failed',
            errors,
        });
    }
    next();
};

module.exports = validate;
module.exports.validate = validate;
`;
        }

        if (lowerPath.includes('ratelimit')) {
            return `const rateLimit = require('express-rate-limit');

const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests, please try again later.' },
});

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many authentication attempts, please try again later.' },
});

module.exports = {
    apiLimiter,
    authLimiter,
};
`;
        }

        if (lowerPath.includes('error')) {
            return `const notFoundHandler = (req, res) => {
    res.status(404).json({
        success: false,
        message: \`Route not found: \${req.method} \${req.originalUrl}\`,
    });
};

const errorHandler = (err, req, res, next) => {
    const status = err.statusCode || err.status || 500;
    const payload = {
        success: false,
        message: err.message || 'Internal Server Error',
    };
    if (err.errors) {
        payload.errors = err.errors;
    }
    if (process.env.NODE_ENV !== 'production' && status >= 500 && err.stack) {
        payload.stack = err.stack;
    }
    res.status(status).json(payload);
};

module.exports = {
    notFoundHandler,
    errorHandler,
};
`;
        }

        return `// Authentication and Authorization Middleware
const jwt = require('jsonwebtoken');
const env = require('../${configFolder}/env');

const authenticate = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ success: false, message: 'Authorization token required' });
    }
    const token = authHeader.split(' ')[1];
    try {
        const decoded = jwt.verify(token, env.jwt.secret);
        req.user = decoded;
        next();
    } catch (err) {
        return res.status(401).json({ success: false, message: 'Invalid or expired token' });
    }
};

const authorize = (...roles) => (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
        return res.status(403).json({ success: false, message: 'Forbidden: Insufficient privileges' });
    }
    next();
};

module.exports = {
    authenticate,
    authorize,
};
`;
    }

    if (lowerPath.includes('validator') || lowerPath.includes('schema')) {
        return `const Joi = require('joi');

const ${entityName}CreateSchema = Joi.object({
    name: Joi.string().min(2).max(128).required(),
    email: Joi.string().email(),
    password: Joi.string().min(6).max(128),
    price: Joi.number().positive(),
    stock: Joi.number().integer().min(0),
    description: Joi.string().allow('', null),
    category_id: Joi.string(),
}).unknown(true);

const validate = (schema) => (req, res, next) => {
    const { error } = schema.validate(req.body, { abortEarly: false });
    if (error) {
        return res.status(400).json({
            success: false,
            message: 'Validation failed',
            errors: error.details.map((d) => d.message),
        });
    }
    next();
};

module.exports = {
    schema: ${entityName}CreateSchema,
    createSchema: ${entityName}CreateSchema,
    validate,
};
`;
    }

    if (lowerPath.endsWith('apierror.js')) {
        return `class ApiError extends Error {
    constructor(statusCode, message, errors = null) {
        super(message);
        this.statusCode = statusCode;
        this.status = statusCode;
        if (errors) this.errors = errors;
    }
}

module.exports = ApiError;
`;
    }

    if (lowerPath.endsWith('sanitize.js')) {
        return `const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const sanitizeValue = (value) => {
    if (typeof value === 'string') return value.trim();
    if (Array.isArray(value)) return value.map(sanitizeValue);
    if (value && typeof value === 'object') {
        const clean = {};
        for (const [k, v] of Object.entries(value)) {
            if (!DANGEROUS_KEYS.has(k)) {
                clean[k] = sanitizeValue(v);
            }
        }
        return clean;
    }
    return value;
};

const sanitizeRequest = (req, res, next) => {
    if (req.body && typeof req.body === 'object') req.body = sanitizeValue(req.body);
    if (req.query && typeof req.query === 'object') req.query = sanitizeValue(req.query);
    if (req.params && typeof req.params === 'object') req.params = sanitizeValue(req.params);
    next();
};

module.exports = {
    sanitizeValue,
    sanitizeRequest,
};
`;
    }

    if (lowerPath.endsWith('server.js') && hasSrcLayout && !lowerPath.includes('/src/')) {
        return `require('dotenv').config();
const app = require('./src/app');

const INITIAL_PORT = Number(process.env.PORT) || 5001;

const startServer = (port) => {
    const server = app.listen(port, () => {
        console.log(\`🚀 Server running on http://localhost:\${port}\`);
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            const nextPort = port + 1;
            console.warn(\`⚠️ Port \${port} is in use, retrying on port \${nextPort}...\`);
            startServer(nextPort);
        } else {
            console.error('Server error:', err);
        }
    });
};

startServer(INITIAL_PORT);
`;
    }

    if (lowerPath.endsWith('app.js') || lowerPath.endsWith('server.js') || lowerPath.endsWith('index.js')) {
        const isInsideSrc = lowerPath.includes('/src/');
        const shouldListenHere = !(isInsideSrc && entryFile === 'server.js');
        const listenBlock = shouldListenHere
            ? `
const startServer = (port) => {
    const server = app.listen(port, () => {
        console.log(\`🚀 Server running on http://localhost:\${port}\`);
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            const nextPort = port + 1;
            console.warn(\`⚠️ Port \${port} is in use, retrying on port \${nextPort}...\`);
            startServer(nextPort);
        } else {
            console.error('Server error:', err);
        }
    });
};

if (require.main === module) {
    startServer(PORT);
}
`
            : '';
        return `const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
require('dotenv').config();

const app = express();
const PORT = Number(process.env.PORT) || 5001;

app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

app.get('/', (req, res) => {
    res.json({
        name: '${projectRoot || 'API'}',
        version: '1.0.0',
        status: 'online',
        health: '/health'
    });
});

app.get('/health', (req, res) => {
    res.status(200).json({ success: true, status: 'UP', timestamp: new Date().toISOString() });
});

app.use((err, req, res, next) => {
    console.error('Unhandled Error:', err.message);
    const status = err.statusCode || err.status || 500;
    res.status(status).json({
        success: false,
        message: err.message || 'Internal Server Error'
    });
});
${listenBlock}
module.exports = app;
`;
    }

    if (lowerPath.endsWith('.md')) {
        return `# ${projectRoot || 'E-Commerce-API'}

Production-grade, secure RESTful API built with Node.js, Express.js, and MySQL.

## Features
- **MVC + Service Layer Architecture**
- **Authentication**: JWT token-based authentication and Bcrypt password hashing
- **Security**: Helmet headers, CORS configuration, parameterized SQL queries
- **Database**: MySQL2 connection pooling with relational schema
- **Validation**: Joi request validation

## Getting Started
\`\`\`bash
npm install
npm run dev
\`\`\`
`;
    }

    if (lowerPath.endsWith('.json')) {
        if (lowerPath.includes('/data/') || lowerPath.startsWith('data/')) {
            return '[]\n';
        }
        return `{\n  "name": "${fileName.replace('.json', '')}"\n}\n`;
    }

    return `// ${fileName}\nmodule.exports = {};\n`;
};

module.exports = {generateDynamicProductionCode};
