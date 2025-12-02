import mongoose from "mongoose";
const { Schema } = mongoose;

const commentSchema = new Schema({
    messageContent: { type: String, required: true, minlength: [1, "Comment must be at least 1 character long"] },
    post: { type: Schema.Types.ObjectId, ref: 'Post', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sentiment: { type: String, enum: ['positive', 'neutral', 'negative'], default: 'neutral' },
    createdAt: { type: Date, default: Date.now }

});

//index to find all comments for a post quickl
commentSchema.index({ post: 1 });
const Comment = mongoose.model('Comment', commentSchema);
export default Comment;

