
import { mongoose, Schema } from "mongoose";
import user from "./users.js";


const postSchema = new Schema({
    content: { type: String, required: true, minlength: [1, "Post content must be at least 1 character long"] },
    status: { type: String, enum: ["draft", "published", "archived"], default: "draft" },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    comments: [{ type: Schema.Types.ObjectId, ref: 'Comment' }],

    createdAt: { type: Date, default: Date.now },
    

});
postSchema.index({user:1})


const Post = mongoose.model('Post', postSchema);
export default Post;