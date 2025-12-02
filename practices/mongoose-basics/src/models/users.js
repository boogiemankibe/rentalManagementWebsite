import mongoose from "mongoose";
const { Schema } = mongoose;
const userSchema = new Schema({
    username: { type: String, unique: true,default: "john Doe",trim:true,minlength:[3,"username must be atleast 3 characters"],index:true},
    email: { type: String, unique: true,required:[true,"email is required"],match:[/^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/,"please fill a valid email address"],lowercase:true,trim:true,index:true},
    password: { type: String, select: false },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    createdAt: { type: Date, default: Date.now }
});
const Users = mongoose.model('Users', userSchema);
export default Users;