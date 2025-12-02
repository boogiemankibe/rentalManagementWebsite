import mongoose from "mongoose";
import initializeDB from "../config/db.js";
import Post from "../models/post.js";
import Comment from "../models/comment.js";
import Car from "../models/car.js";
import Book from "../models/book.js";
import User from "../models/auth.js";
import Property from "../models/property.js";

export default async function testModel() {
  await initializeDB();
  await User.deleteMany({});
  await Book.deleteMany({});
  await Property.deleteMany({});
  await Car.deleteMany({});

  console.log("🔌succssful connection ........................")
  try {
    const User1 = new User({ email: "Boogeiman@gamil.com", password: "password123" });
    await User1.save();
    const isMatch = await User1.comparePassword("password12");
    console.log(isMatch ? "Correct password" : "Wrong password");



    // for proeprty
    // build indexes afte connectinf
    
    await Property.createIndexes();
   
   // 🧪 4. Insert many documents WITHOUT index
  const manyDocs1 = Array.from({ length: 3000 }, (_, i) => ({
  name: `Property ${i}`,
  location: i % 2 === 0 ? "Nairobi" : "Mombasa",
  type: i % 3 === 0 ? "house" : "apartment",
  price: Math.floor(Math.random() * 5000) + 1000,
  }));
  console.time('with index:');
await Property.insertMany(manyDocs1);


    console.timeEnd('with index:');
   
   
// 🧹 3. Drop index to test again WITHOUT index
await Property.collection.dropIndex('name_text_location_text'); // name may vary; check with `await Property.collection.getIndexes()`

// 🧪 4. Insert many documents WITHOUT index
const manyDocs = Array.from({ length: 3000 }, (_, i) => ({
  name: `Property ${i}`,
  location: i % 2 === 0 ? "Nairobi" : "Mombasa",
  type: i % 3 === 0 ? "house" : "apartment",
  price: Math.floor(Math.random() * 5000) + 1000,
}));

console.time('bulkInsertWithoutIndex');
await Property.insertMany(manyDocs);
console.timeEnd('bulkInsertWithoutIndex');

    // 🏗️ 5. Rebuild index once at the end
    console.time('rebuilding index');
    await Property.createIndexes();
    console.timeEnd('rebuilding index');
    // adding the time for both the  when inserting with the index and rebuilding
    console.log("Indexes rebuilt.");
    

// 🔍 6. Run sample searches
//console.log("Search results (Nairobi):", await Property.find({ $text: { $search: "Nairobi apartment" } }));

  
    


   
   
    
    //const similarProperties = await Property1.findSimilarProperties();
    //console.log("Similar properties:", similarProperties);
    // for brand
    const car1 = new Car({ brand: "Toyota", model: "Corolla", year: 2020 });
    await car1.save();
    const car2 = new Car({ brand: "Honda", model: "Civic", year: 2019 });
    await car2.save();
    //the same brand now
    const car3 = new Car({ brand: "Toyota", model: "Camry", year: 2021 });
    await car3.save();
    const toyotas = await Car.findByBrand("Toyota");
    console.log("Toyota cars:", toyotas);
    //for books now
    const book1 = new Book({ title: "the greate Gatspy", author: "F. Scott Fitzgerald", genre: "Fiction", publishedDate: new Date('1925-04-10') });
    const book2 = new Book({ title: "Tender is the Night", author: "F. Scott Fitzgerald", genre: "Fiction", publishedDate: new Date('1934-04-12') });
    const book3 = new Book({ title: "deep work", author: "Cal Newport", genre: "Self-help", publishedDate: new Date('2016-01-05') });
    await Promise.all([book1.save(), book2.save(), book3.save()]);
    const fitzgeraldBooks = await book1.findBooksBySameAuthor();
    console.log("Books by F. Scott Fitzgerald:", fitzgeraldBooks);
    const recentBooks = await Book.findRecentBooks();
    console.log("Recent books:", recentBooks);
    const oneBook = await Book.findOne({ title: "the greate Gatspy" });
    // user find to get all books 
    const allBooks = await Book.find();
    // find obe booke by otuhto
    const oneBookByAuthor = await Book.findOne({ author: "F. Scott Fitzgerald" });
    // get bok by id it finds the great gatspy
    const oneBookById = await Book.findById('68eb750a35bddf9cfb0d4ba3');
    //sort and limit to show the most renct one
    const mostRecentBook = await Book.find().sort({ publishedDate: -1 }).limit(1).select(`title author publishedDate`)
    /// Querr helpers for property
    //const cheapApartments = await Property.find().byType('apartment').byPrice(0, 2200).select("name price");
    //console.log("Cheap apartments:", cheapApartments);

  } catch (error) {
    console.error("❌ Error creating user, post, or comment:", error.message);
    console.error(error); // full trace
  } finally {
   
  }
}
