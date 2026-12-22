import { generateCodeVerifier, generateState, type OAuth2Tokens } from "arctic";
import { eq } from "drizzle-orm";
import * as v from "valibot";

import { db } from "../../lib/db";
import * as schema from "../../lib/db/schema";
import type { User } from "../../types";
import { UsernameSchema } from "../../user/models";
import { userService } from "../../user/service";

/** The parts of an Arctic provider with PKCE that sign-in uses. */
interface Provider {
  createAuthorizationURL(state: string, codeVerifier: string, scopes: string[]): URL;
  validateAuthorizationCode(code: string, codeVerifier: string): Promise<OAuth2Tokens>;
}

/** What a provider's profile says about its owner, in the same form for every provider. */
export interface Identity {
  accountId: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  /** The name to suggest for a new account. */
  username?: string;
}

export class UnverifiedEmailExistsError extends Error {
  constructor(message = "An unverified account with this email already exists") {
    super(message);
    this.name = "UnverifiedEmailExistsError";
  }
}

/** Signing in with a provider's account. A provider only adds its endpoints and how to read its profile. */
export abstract class OAuthClient<Profile> {
  protected abstract readonly name: "google" | "discord";
  protected abstract readonly provider: Provider;
  protected abstract readonly scopes: string[];
  protected abstract readonly profileUrl: string;
  protected abstract readonly profileSchema: v.GenericSchema<unknown, Profile>;
  protected abstract identify(profile: Profile): Identity;

  getAuthorizationURL() {
    const state = generateState();
    const codeVerifier = generateCodeVerifier();
    const url = this.provider.createAuthorizationURL(state, codeVerifier, this.scopes);
    return { url, state, codeVerifier };
  }

  async validateAuthorizationCode(code: string, codeVerifier: string) {
    return await this.provider.validateAuthorizationCode(code, codeVerifier);
  }

  private async getProfile(token: string) {
    const response = await fetch(this.profileUrl, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) return null;
    return v.parse(this.profileSchema, await response.json());
  }

  async getOrCreateUser(token: string) {
    const profile = await this.getProfile(token);
    if (!profile) return null;

    const user = await userService.getUserByOAuthAccount(this.name, this.identify(profile).accountId);
    return user ?? (await this.createOrMergeUser(profile));
  }

  async createOrMergeUser(profile: Profile) {
    const identity = this.identify(profile);
    if (!identity.emailVerified) return null;

    const user = await userService.getUserByEmailWithPassword(identity.email);
    if (!user) return await this.createUser(identity);

    // Whoever signed up with a password never proved they own the address: linking would let them into this account.
    if (!user.emailVerified && user.password) throw new UnverifiedEmailExistsError();

    return await this.mergeUser(user, identity);
  }

  /** Links the provider's account to an existing user. The provider verified the address, so it counts as verified. */
  async mergeUser(user: User, identity: Identity): Promise<User> {
    const changes = { image: user.image ?? identity.image, emailVerified: true };

    await db.transaction(async (tx) => {
      if (changes.image !== user.image || !user.emailVerified) {
        await tx.update(schema.users).set(changes).where(eq(schema.users.id, user.id));
      }
      await tx
        .insert(schema.oauthAccounts)
        .values({ userId: user.id, provider: this.name, providerAccountId: identity.accountId });
    });

    return { ...user, ...changes };
  }

  async createUser(identity: Identity): Promise<User> {
    const { email, image } = identity;
    const username = await this.freeUsername(identity.username);

    return await db.transaction(async (tx) => {
      const [user] = await tx.insert(schema.users).values({ email, emailVerified: true, image, username }).returning();
      if (!user) throw new Error(`Failed to create ${this.name} user`);

      await tx
        .insert(schema.oauthAccounts)
        .values({ userId: user.id, provider: this.name, providerAccountId: identity.accountId });
      return user;
    });
  }

  /** The suggested name if it's valid and free. Without one, the user picks it after signing in. */
  private async freeUsername(suggested: string | undefined) {
    const { success, output } = v.safeParse(UsernameSchema, suggested);
    if (!success || (await userService.getUserByUsername(output))) return undefined;
    return output;
  }
}
