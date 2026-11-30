const jwt = require('jsonwebtoken');
const pool = require('../db');
const { revokeToken } = require('../services/tokenRevocation.service');
const { hashPassword, verifyPassword } = require('../utils/password');

function signToken(payload){
    return jwt.sign(payload, process.env.JWT_SECRET, {
        expiresIn: process.env.JWT_EXPIRES_IN || '1d'
    });
}

// POST /auth/register
 async function register(req, res) {
    try {
        const {name , email, password, phone_number} = req.body;
        // Public sign-up must never assign a privileged role from client input.
        const roleCode = "STUDENT";
        //1. Validate input
        if(!name || !email || !password){
            return res.status(400).json({message: "Name, email, and password are required"});
        }
        //2. Check if user already exists
        const [existingUser] = await pool.query(
            'SELECT user_id FROM `user` WHERE email = ? LIMIT 1',
            [email]
        )
        if(existingUser.length > 0){
            return res.status(409).json({message: "User already exists"});
        };
        //4. Insert new user into database
        const hashedPassword = await hashPassword(password);
        const [result] = await pool.query(
            'INSERT INTO `user` (name, email, password, phone_number, code, grade, is_deleted, is_oauth2, created_by) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)',
            [name, email, hashedPassword, phone_number || null, roleCode, null, 'anonymousUser']
        )

        return res.status(201).json({message: "User registered successfully ", userId: result.insertId});
    } catch (error) {
        console.error('Error during registration:', error);
        return res.status(500).json({message: "Internal server error", error: error.message});

    }
}
// POST /auth/login
async function login(req, res){
    try {
        const { email, password } = req.body;
        
        if(!email || ! password){
            return res.status(400).json({ message: 'Email and password are required' });
        }

        const [rows] = await pool.query(
            "SELECT user_id, email, password, name FROM `user` WHERE email = ? AND is_deleted = 0 LIMIT 1 ",
            [email]
        )
        if(rows.length === 0){
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        const user = rows[0];
        const ok = await verifyPassword(password, user.password);

        if(!ok){
            return res.status(401).json({message: "Invalid email or password"})
        }

        const token = signToken({ user_id: user.user_id, email: user.email});

        return res.json({
            accessToken: token,
            user: {
                user_id: user.user_id,
                email: user.email,
                name: user.name
            }
        })
    }
    catch(error){
        console.error('Error during login:', error);    
        return res.status(500).json({ message: 'Internal server error' });}
    }

// POST /auth/logout
async function logout(req, res) {
    try {
        await revokeToken(req.authToken, req.user);
        return res.status(200).json({ message: "Logout successful" });
    } catch (error) {
        console.error('Error during logout:', error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

module.exports = {
    login,
    register,
    logout
};
