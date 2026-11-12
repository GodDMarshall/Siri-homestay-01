import 'server-only';

// The public API of the booking core (reference: docs/BOOKING_API.md).
//
// Server code imports from here: `import { createReservation } from '@/lib/booking'`.
// Client components must not: this file pulls in the database. They import the
// pure modules directly instead: `@/lib/booking/types`, `/status`, `/errors`,
// `/contact`, `/rules` and `@/lib/dates`.

export * from './types';
export * from './errors';
export * from './status';
export * from './contact';
export {
  checkBlockDates,
  checkEnquiryStay,
  checkReservationDates,
  EARLIEST_RESERVATION_DATE,
  latestEnquiryCheckIn,
  MAX_BLOCK_NIGHTS,
  MAX_RESERVATION_DAYS_AHEAD,
  MAX_RESERVATION_NIGHTS,
  MAX_UNITS_PER_REQUEST,
  type EnquiryLimits,
  type EnquiryRuleContext,
  type EnquiryStay,
} from './rules';

export { guestInputSchema, issuesToFieldErrors, parseInput } from './validation';

export { withTransaction, type Db, type Tx } from './sql';

export {
  generateReference,
  isReference,
  normaliseReference,
  REFERENCE_ALPHABET,
  REFERENCE_LENGTH,
  REFERENCE_PREFIX,
  referenceKind,
  type ReferenceKind,
} from './references';

export {
  getProperty,
  PROPERTY_SLUG,
  updatePropertySettings,
  updatePropertySettingsInTx,
  type UpdatePropertySettingsInput,
} from './property';

export { listSourceChannels } from './sources';

export {
  createRoomType,
  createRoomTypeInTx,
  createUnit,
  createUnitInTx,
  getRoomType,
  getUnit,
  getUnitsByIds,
  listRoomTypes,
  listUnits,
  setUnitStatus,
  setUnitStatusInTx,
  updateRoomType,
  updateRoomTypeInTx,
  updateUnit,
  updateUnitInTx,
  type CreateRoomTypeInput,
  type CreateUnitInput,
  type SetUnitStatusInput,
  type SetUnitStatusResult,
  type UpdateRoomTypeInput,
  type UpdateUnitInput,
} from './inventory';

export {
  findOrCreateGuest,
  findOrCreateGuestInTx,
  getGuest,
  getGuestHistory,
  listGuests,
  updateGuest,
  updateGuestInTx,
  type FindOrCreateGuestOptions,
  type GuestHistory,
  type ListGuestsFilter,
  type UpdateGuestInput,
} from './guests';

export {
  countFreeUnitsPerNight,
  findFirstConflict,
  findFreeUnits,
  findHolders,
  getCalendar,
  getUnitAvailability,
  MAX_AVAILABILITY_DAYS,
  type FindHoldersFilter,
} from './availability';

export {
  addEnquiryNote,
  addEnquiryNoteInTx,
  convertEnquiryToReservation,
  convertEnquiryToReservationInTx,
  countEnquiriesByStatus,
  createEnquiry,
  createEnquiryInTx,
  DEFAULT_ENQUIRY_CHANNEL,
  getEnquiry,
  getEnquiryByReference,
  listEnquiries,
  setEnquiryStatus,
  setEnquiryStatusInTx,
  type ConvertEnquiryInput,
  type ConvertEnquiryResult,
  type CreateEnquiryInput,
  type ListEnquiriesFilter,
} from './enquiries';

export {
  cancelReservation,
  cancelReservationInTx,
  changeReservationDates,
  changeReservationDatesInTx,
  changeReservationUnits,
  changeReservationUnitsInTx,
  createReservation,
  createReservationInTx,
  findReservationByExternalReference,
  getReservation,
  getReservationByReference,
  listArrivals,
  listDepartures,
  listReservations,
  recordReservationPayment,
  recordReservationPaymentInTx,
  reopenCancelledReservation,
  reopenCancelledReservationInTx,
  setReservationStatus,
  setReservationStatusInTx,
  updateReservationDetails,
  updateReservationDetailsInTx,
  type CancelReservationInput,
  type ChangeReservationDatesInput,
  type ChangeReservationUnitsInput,
  type CreateReservationInput,
  type ListReservationsFilter,
  type RecordReservationPaymentInput,
  type ReopenReservationInput,
  type SetReservationStatusInput,
  type UpdateReservationDetailsInput,
} from './reservations';
export type { ReservationOrder } from './queries';

export {
  createBlock,
  createBlockInTx,
  getBlock,
  listBlocks,
  removeBlock,
  removeBlockInTx,
  type CreateBlockInput,
  type ListBlocksFilter,
} from './blocks';

export {
  createRatePlan,
  createRatePlanInTx,
  getRatePlan,
  listRatePlans,
  publishRatePlan,
  setRatePlanPublished,
  setRatePlanPublishedInTx,
  updateRatePlan,
  updateRatePlanInTx,
  type CreateRatePlanInput,
  type UpdateRatePlanInput,
} from './rates';

export {
  DASHBOARD_OCCUPANCY_NIGHTS,
  getDashboardSummary,
  type DashboardOptions,
} from './dashboard';
