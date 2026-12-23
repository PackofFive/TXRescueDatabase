export const awaitingShelterTransferPath = "/shelter-express/offers?kind=tag_request&view=accepted";
export const shelterPickupFollowUpPath = `${awaitingShelterTransferPath}&pickup=48h`;

type TagApproval = { approved_at: string | null };

export type ShelterPickupOffer = TagApproval & {
  offer_type: string;
  status: string;
  transfer_completed_at: string | null;
};

function approvalTime({ approved_at }: TagApproval): number {
  const timestamp = approved_at ? Date.parse(approved_at) : NaN;
  return Number.isFinite(timestamp) ? timestamp : Infinity;
}

export function isAwaitingShelterTransfer(offer: ShelterPickupOffer): boolean {
  return offer.offer_type === "tag_request" && offer.status === "accepted" && !offer.transfer_completed_at;
}

export function isShelterPickupFollowUpDue(offer: ShelterPickupOffer, now: number): boolean {
  return isAwaitingShelterTransfer(offer) && approvalTime(offer) <= now - 48 * 60 * 60 * 1000;
}

export function compareShelterTagApprovals(a: TagApproval, b: TagApproval): number {
  const first = approvalTime(a);
  const second = approvalTime(b);
  return first === second ? 0 : first - second;
}
