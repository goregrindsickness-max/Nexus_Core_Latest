import React from 'react';
import BaseBlackBookView from '../portals/Band/BlackBookView';
import { Band, UserProfile, Offer, UserReview } from '../../types';

export interface BlackBookViewProps {
  onBack: () => void;
  triggerNotification: (msg: string) => void;
  userProfile: UserProfile | null;
  setUserProfile: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  activeBandId?: string;
  activeBandName: string;
  activeBand?: Band | null;
  offers: Offer[];
  blockedPromoters?: string[];
  onUpdateOffer: (offer: Offer) => void;
  onCreateOffer?: (offer: Offer) => void;
  userReviews: UserReview[];
  venues: any[];
  setVenues: React.Dispatch<React.SetStateAction<any[]>>;
}

export const BlackBookView: React.FC<BlackBookViewProps> = ({
  onBack,
  triggerNotification,
  userProfile,
  setUserProfile,
  activeBandId,
  activeBandName,
  activeBand = null,
  offers,
  blockedPromoters = [],
  onUpdateOffer,
  onCreateOffer,
  userReviews,
  venues,
  setVenues,
}) => {
  return (
    <div className="flex-grow overflow-hidden">
      <BaseBlackBookView
        onBack={onBack}
        triggerNotification={triggerNotification}
        userProfile={userProfile}
        setUserProfile={setUserProfile}
        activeBandId={activeBandId}
        activeBandName={activeBandName}
        activeBand={activeBand}
        offers={offers}
        blockedPromoters={blockedPromoters}
        onUpdateOffer={onUpdateOffer}
        onCreateOffer={onCreateOffer}
        userReviews={userReviews}
        venues={venues}
        setVenues={setVenues}
      />
    </div>
  );
};

export default BlackBookView;
