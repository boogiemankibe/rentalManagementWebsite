import mongoose from "mongoose";
import { Schema } from "mongoose";

const bookSchema = new Schema({ title: String, author: String, genre: String, publishedDate: { type: Date, default: Date.now } });
bookSchema.methods.findBooksBySameAuthor = async function () {
    return mongoose.model('Book').find({author:this.author})
    
}

//static method
bookSchema.statics.findRecentBooks = async function (year=1900) {
    const cutoff = new Date(`${year}-01-01`);
    return this.find({ publishedDate: { $gte: cutoff } });
        
}

//instance method
bookSchema.methods.getBookInfo = async function () { 
    return `${this.title} by ${this.author}, Genre: ${this.genre}, Published on: ${this.publishedDate.toDateString()}`;
}

const Book = new mongoose.model("Book", bookSchema);
export default Book;