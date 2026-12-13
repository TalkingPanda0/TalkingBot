import { Message } from "discord.js";
import { Command } from "./commands.ts";
import { TalkingBot } from "./talkingbot.ts";
import { RequestHandler } from "express";

export interface MessageData {
  id: string;
  badges: string[];
  displayName: string;
  color: string;
  message: string;
  emoteOffsets: string;
  userId: string;
  platform: string;
  isUserMod: boolean;
  isUserVip?: boolean;
  isUserSub?: boolean;
  replyId: string | null;
  isFirst: boolean;
  isAction?: boolean;
  isCommand: boolean;
  highlightMessage: string | null;
  highlightColor: string | null;
  channelId?: string;
  timestamp: Date;
  gif?: string;
  reply: (message: string, replyToUser: boolean) => void | Promise<void>;
  banUser: (reason: string, duration?: number) => void | Promise<void>;
}

export type MessageListener = (data: MessageData) => void | Promise<void>;
export type DiscordMessageListener = (data: Message) => void | Promise<void>;
export type Listener = () => void | Promise<void>;

export type RedemptionStatus = "FULFILLED" | "CANCELED";
export interface ChannelRedemption {
  id: string;
  broadcasterId: string;
  broadcasterName: string;
  broadcasterDisplayName: string;
  userId: string;
  userName: string;
  userDisplayName: string;
  input: string;
  status: string;
  rewardId: string;
  rewardTitle: string;
  rewardCost: number;
  rewardPrompt: string;
  redemptionDate: Date;

  updateStatus: (newStatus: RedemptionStatus) => Promise<any>;
}

export type ChannelPointRewardStatus = ChannelPointReward & {
  id: string;
  isPaused: boolean;
};

export type ChannelRedemptionListener = (
  data: ChannelRedemption,
) => Promise<void>;

export interface ChannelPointReward {
  autoFulfill?: boolean;
  backgroundColor?: string;
  cost: number;
  globalCooldown?: number | null;
  isEnabled?: boolean;
  maxRedemptionsPerStream?: number | null;
  maxRedemptionsPerUserPerStream?: number | null;
  prompt?: string;
  title: string;
  userInputRequired?: boolean;
}

export interface ModuleContext {
  registerCommand(name: string, command: Command): void;
  onChatMessage(listener: MessageListener): void;
  onDiscordMessage(listener: DiscordMessageListener): void;

  channelPointReward(
    reward: ChannelPointReward,
  ): Promise<ChannelPointRewardStatus>;
  removeChannelPoint(rewardId: string): Promise<void>;
  setChannelPointPaused(rewardId: string, paused: boolean): Promise<void>;
  setChannelPointEnabled(rewardId: string, enabled: boolean): Promise<void>;
  setRedemptionStatus(
    rewardId: string,
    redemptionId: string,
    status: RedemptionStatus,
  ): Promise<void>;
  onChannelPointReward(
    rewardId: string,
    listener: ChannelRedemptionListener,
  ): void;

  onStreamOnline(Listener: Listener): void;

  registerRoute(method: "GET" | "POST" | "PUT" | "DELETE", path: string, handler: RequestHandler,modOnly: boolean | undefined): void;
  onStreamOffline(Listener: Listener): void;

  bot: TalkingBot;
}

export abstract class BotModule {
  name: string = "";

  async init(ctx: ModuleContext) {
    console.log(`${this.name} loaded!`);
  }

  onUnload() {
    console.log(`${this.name} unloaded!`);
  }
}
