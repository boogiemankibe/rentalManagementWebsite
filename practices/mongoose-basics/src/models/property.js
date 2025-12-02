import mongoose from "mongoose";
import { Schema } from "mongoose";

const propertySchema = new Schema({
    name: String,
    type: String,
    price: Number,
    location: String,
}, { autoIndex: false })

propertySchema.methods.findSimilarProperties = async function () {
    return mongoose.model('Property').find({ type: this.type });
}

//Query helper 
//filter By Type
propertySchema.query.byType = function (type) {
    return this.where({ type: new RegExp(type, 'i') });
};
// filter by price 
propertySchema.query.byPrice = function (min, max) {
    return this.where ({price: {$gte: min, $lte: max}})
}

// models/property.js (or wherever)
propertySchema.index({ name: 'text', location: 'text' });
const Property = mongoose.model('Property', propertySchema);


export default Property;