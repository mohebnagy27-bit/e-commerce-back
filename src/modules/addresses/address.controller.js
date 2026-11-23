import { asyncHandler } from '../../utils/asyncHandler.js';
import { toSavedAddress } from './address.serializer.js';
import * as addresses from './address.service.js';
import { validateSavedAddressBody } from './address.validation.js';

export const getMine = asyncHandler(async (req, res) => {
  const address = await addresses.getSavedAddress(req.user.id);
  res.status(200).json({ success: true, data: { address: toSavedAddress(address) } });
});

export const updateMine = asyncHandler(async (req, res) => {
  const address = await addresses.updateSavedAddress(req.user.id, validateSavedAddressBody(req.body));
  res.status(200).json({ success: true, message: 'Saved address updated.', data: { address: toSavedAddress(address) } });
});
