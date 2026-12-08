import {
  MessageSquare,
  Shield,
  UserCheck,
  UserMinus,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';

/** Common events named by what a bot does about them, with an icon. */
export interface BehaviorPreset {
  eventType: string;
  labelKey: string;
  descriptionKey: string;
  icon: LucideIcon;
}

export const BEHAVIOR_PRESETS: BehaviorPreset[] = [
  {
    eventType: 'message.received',
    labelKey: 'bots.behaviorReplyMessages',
    descriptionKey: 'bots.behaviorReplyMessagesDescription',
    icon: MessageSquare,
  },
  {
    eventType: 'group.member_joined',
    labelKey: 'bots.behaviorWelcomeMembers',
    descriptionKey: 'bots.behaviorWelcomeMembersDescription',
    icon: UserPlus,
  },
  {
    eventType: 'group.member_left',
    labelKey: 'bots.behaviorHandleDepartures',
    descriptionKey: 'bots.behaviorHandleDeparturesDescription',
    icon: UserMinus,
  },
  {
    eventType: 'friend.request_received',
    labelKey: 'bots.behaviorReviewFriendRequests',
    descriptionKey: 'bots.behaviorReviewFriendRequestsDescription',
    icon: UserCheck,
  },
  {
    eventType: 'group.member_banned',
    labelKey: 'bots.behaviorHandleModeration',
    descriptionKey: 'bots.behaviorHandleModerationDescription',
    icon: Shield,
  },
];
