import mongoose from "mongoose";
import { Schema } from "mongoose";
import bcrypt from 'bcrypt'



const userSchema = new Schema({ email: String, password: String });

userSchema.pre('save', async function (next) {
    if (!this.isModified('password')) return;
        const saltRounds = await bcrypt.genSalt(10);
        this.password = await bcrypt.hash(this.password, saltRounds);
        next();

    
})

userSchema.methods.comparePassword = async function (plainPassword) {
    return await bcrypt.compare(plainPassword, this.password);
    
}

const User = new mongoose.model( "User",userSchema );
export default User;