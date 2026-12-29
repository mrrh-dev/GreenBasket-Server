import { Schema, model } from 'mongoose';

const productSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, required: true },
    image: { type: String, required: true },
    category: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
      index: true,
    },
    store: {
      type: Schema.Types.ObjectId,
      ref: 'Store',
      required: true,
      index: true,
    },
    unit: { type: String, required: true },
    price: { type: Number, required: true, min: 1 },
    discountPrice: { type: Number, min: 1 },
    // Price the customer pays; stored so that it can be filtered and sorted.
    finalPrice: { type: Number, required: true },
    stock: { type: Number, required: true, min: 0 },
  },
  { timestamps: true },
);

productSchema.pre('validate', function () {
  this.finalPrice = this.discountPrice ?? this.price;
});

export const Product = model('Product', productSchema);
