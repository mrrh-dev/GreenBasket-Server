import type { ClientSession } from 'mongoose';
import { Store } from '../models/Store.js';
import { User } from '../models/Users.js';

/** Stores customers may buy from: active, and not run by a deactivated manager. */
export async function visibleStoreIds(session: ClientSession | null = null) {
  const inactive = await User.find({ role: 'manager', isActive: false })
    .session(session)
    .distinct('_id');

  return Store.find({ isActive: true, manager: { $nin: inactive } })
    .session(session)
    .distinct('_id');
}
