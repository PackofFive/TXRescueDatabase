export const backupShelterHelpOffersPath = "/shelter-express/offers?kind=help&view=backup";

type ShelterQueueOffer = {
  status: string;
  offer_type: string;
  transfer_completed_at: string | null;
  help_need_covered: boolean;
};

const reviewStatuses = new Set(["new", "reviewing", "contacted"]);

export function canReviewShelterOffer(offer: ShelterQueueOffer) {
  return !offer.transfer_completed_at && reviewStatuses.has(offer.status);
}

export function isOpenShelterOffer(offer: ShelterQueueOffer) {
  return !offer.transfer_completed_at && (reviewStatuses.has(offer.status) || offer.status === "accepted");
}

export function isBackupShelterHelpOffer(offer: ShelterQueueOffer) {
  return offer.offer_type !== "tag_request" && offer.help_need_covered && isOpenShelterOffer(offer);
}

export function shelterOfferNeedsAction(offer: ShelterQueueOffer) {
  return canReviewShelterOffer(offer) && !isBackupShelterHelpOffer(offer);
}

export function isActiveAcceptedShelterOffer(offer: ShelterQueueOffer) {
  return offer.status === "accepted" && !offer.transfer_completed_at && !isBackupShelterHelpOffer(offer);
}
