import { Google } from "arctic";

import { env } from "../../config/env";
import { OAuthClient } from "./client";
import { type GoogleProfile, googleProfileSchema } from "./models";

class GoogleOAuthClient extends OAuthClient<GoogleProfile> {
  protected readonly name = "google";
  protected readonly provider = new Google(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    `${env.NODE_ENV === "development" ? "https://fwd.host/" : ""}${env.API_URL}/v1.0/auth/providers/google/callback`,
  );
  protected readonly scopes = ["openid", "profile", "email"];
  protected readonly profileUrl = "https://openidconnect.googleapis.com/v1/userinfo";
  protected readonly profileSchema = googleProfileSchema;

  protected identify(profile: GoogleProfile) {
    return {
      accountId: profile.sub,
      email: profile.email,
      emailVerified: profile.email_verified,
      image: getHighResGoogleProfileImage(profile.picture),
    };
  }
}

function getHighResGoogleProfileImage(pictureUrl: string | undefined, size = 256): string | null {
  if (!pictureUrl) return null;

  const baseUrl = pictureUrl.replace(/=s\d+-c$/, "");
  return `${baseUrl}=s${size}-c`;
}

export const googleOAuthClient = new GoogleOAuthClient();
