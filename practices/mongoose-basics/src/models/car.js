import mongoose from "mongoose";
import { Schema } from "mongoose";

const carSchema = new Schema({
  brand: String,
  model: String,
  year: Number,
});

carSchema.methods.getCarInfo = async function () {
  return `This car is a ${this.brand} ${this.model} (${this.year})`;
};

//static method
carSchema.statics.findByBrand = async function (brand) {
    return this.find({ brand: brand });
}

const Car = mongoose.model("Car", carSchema);

export default Car;
