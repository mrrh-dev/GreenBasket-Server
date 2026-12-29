import { Schema, model } from 'mongoose';

const storeSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    description: { type: String, default: '' },
    address: { type: String, required: true },
    phone: { type: String, default: '' },
    image: { type: String, default: '' },
    manager: { type: Schema.Types.ObjectId, ref: 'User' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

// One manager runs at most one store; stores without a manager are allowed.
storeSchema.index(
  { manager: 1 },
  { unique: true, partialFilterExpression: { manager: { $type: 'objectId' } } },
);

export const Store = model('Store', storeSchema);
