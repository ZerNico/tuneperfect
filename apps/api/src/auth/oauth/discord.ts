import { Discord } from "arctic";

import { env } from "../../config/env";
import { OAuthClient } from "./client";
import { type DiscordProfile, discordProfileSchema } from "./models";

class DiscordOAuthClient extends OAuthClient<DiscordProfile> {
  protected readonly name = "discord";
  protected readonly provider = new Discord(
    env.DISCORD_CLIENT_ID,
    env.DISCORD_CLIENT_SECRET,
    `${env.API_URL}/v1.0/auth/providers/discord/callback`,
  );
  protected readonly scopes = ["identify", "email"];
  protected readonly profileUrl = "https://discord.com/api/users/@me";
  protected readonly profileSchema = discordProfileSchema;

  protected identify(profile: DiscordProfile) {
    return {
      accountId: profile.id,
      email: profile.email,
      emailVerified: profile.verified,
      image: profile.avatar ? `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.png` : null,
      username: profile.username,
    };
  }
}

export const discordOAuthClient = new DiscordOAuthClient();
