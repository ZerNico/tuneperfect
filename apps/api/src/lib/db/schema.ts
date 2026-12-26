import * as p from "drizzle-orm/pg-core";
import { uniqueIndex } from "drizzle-orm/pg-core";

import { lower } from "../../utils/db";

const timestampColumns = {
  createdAt: p
    .timestamp("created_at")
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: p
    .timestamp("updated_at")
    .notNull()
    .$onUpdateFn(() => new Date()),
};

export const users = p.pgTable(
  "users",
  {
    id: p.uuid("id").primaryKey().defaultRandom(),
    username: p.text("username").unique(),
    password: p.text("password"),
    email: p.text("email").notNull().unique(),
    emailVerified: p.boolean("email_verified").notNull().default(false),
    image: p.text("image"),
    /** Set by hand in the database. Never part of an input or of what other people see. */
    role: p
      .text("role", { enum: ["user", "admin"] })
      .notNull()
      .default("user"),
    lobbyId: p.varchar("lobby_id").references(() => lobbies.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    ...timestampColumns,
  },
  (table) => [
    uniqueIndex("email_unique_index").on(lower(table.email)),
    uniqueIndex("username_unique_index").on(lower(table.username)),
    p.index("users_lobby_id_index").on(table.lobbyId),
  ],
);

export const refreshTokens = p.pgTable(
  "refresh_tokens",
  {
    token: p.text("token").primaryKey(),
    // Names the login for its owner: the token itself changes on every refresh
    id: p.uuid("id").notNull().defaultRandom().unique(),
    userId: p
      .uuid("user_id")
      .references(() => users.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      })
      .notNull(),
    userAgent: p.text("user_agent").notNull(),
    expires: p.timestamp("expires").notNull(),
    // The token this one replaced, kept briefly so a refresh racing the rotation still works
    previousToken: p.text("previous_token"),
    rotatedAt: p.timestamp("rotated_at"),
    ...timestampColumns,
  },
  (table) => [
    p.index("refresh_tokens_user_id_index").on(table.userId),
    p.index("refresh_tokens_previous_token_index").on(table.previousToken),
  ],
);

export const verificationTokens = p.pgTable(
  "verification_tokens",
  {
    token: p.text("token").primaryKey(),
    userId: p
      .uuid("user_id")
      .references(() => users.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      })
      .notNull(),
    type: p.text("type", { enum: ["email_verification", "password_reset"] }).notNull(),
    expires: p.timestamp("expires").notNull(),
    ...timestampColumns,
  },
  (table) => [p.index("verification_tokens_user_id_index").on(table.userId)],
);

export const oauthAccounts = p.pgTable(
  "oauth_accounts",
  {
    provider: p.text("provider").notNull(),
    providerAccountId: p.text("provider_account_id").notNull(),
    userId: p.uuid("user_id").references(() => users.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    ...timestampColumns,
  },
  (table) => [p.primaryKey({ columns: [table.provider, table.providerAccountId] })],
);

export const lobbies = p.pgTable(
  "lobbies",
  {
    id: p.varchar("id").primaryKey().unique(),
    clubId: p.uuid("club_id").references(() => clubs.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    ...timestampColumns,
  },
  (table) => [p.index("lobbies_club_id_index").on(table.clubId)],
);

export const highscores = p.pgTable(
  "highscores",
  {
    hash: p.varchar("hash").notNull(),
    userId: p
      .uuid("user_id")
      .references(() => users.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      })
      .notNull(),
    score: p.integer("score").notNull(),
    difficulty: p
      .text("difficulty", { enum: ["easy", "medium", "hard"] })
      .notNull()
      .default("easy"),
    ...timestampColumns,
  },
  (table) => [p.primaryKey({ columns: [table.hash, table.userId, table.difficulty] })],
);

export const clubs = p.pgTable("clubs", {
  id: p.uuid("id").primaryKey().defaultRandom(),
  name: p.varchar("name", { length: 255 }).notNull(),
  ...timestampColumns,
});

export const clubMembers = p.pgTable(
  "club_members",
  {
    clubId: p
      .uuid("club_id")
      .notNull()
      .references(() => clubs.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    userId: p
      .uuid("user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    role: p
      .text("role", { enum: ["owner", "admin", "member"] })
      .notNull()
      .default("member"),
    ...timestampColumns,
  },
  (table) => [
    p.primaryKey({ columns: [table.clubId, table.userId] }),
    p.index("club_members_user_id_index").on(table.userId),
  ],
);

export const clubInvites = p.pgTable(
  "club_invites",
  {
    clubId: p
      .uuid("club_id")
      .notNull()
      .references(() => clubs.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    inviterId: p
      .uuid("inviter_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    inviteeId: p
      .uuid("invitee_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    ...timestampColumns,
  },
  (table) => [
    p.primaryKey({ columns: [table.clubId, table.inviteeId] }),
    p.index("club_invites_invitee_id_index").on(table.inviteeId),
  ],
);

/** Every version this API was deployed as, so every released game. Reports from others are refused. */
export const releases = p.pgTable("releases", {
  version: p.text("version").primaryKey(),
  ...timestampColumns,
});

/** How often something happened on a day. Grows with the days, not with the players. */
export const dailyCounts = p.pgTable(
  "daily_counts",
  {
    day: p.date("day").notNull(),
    event: p.text("event").notNull(),
    value: p.text("value").notNull(),
    version: p.text("version").notNull(),
    count: p.integer("count").notNull(),
  },
  (table) => [p.primaryKey({ columns: [table.day, table.event, table.value, table.version] })],
);

/** GitHub only knows how often a file was downloaded in total: what it said last, to tell what's new. */
export const downloadTotals = p.pgTable(
  "download_totals",
  {
    version: p.text("version").notNull(),
    system: p.text("system").notNull(),
    total: p.integer("total").notNull(),
  },
  (table) => [p.primaryKey({ columns: [table.version, table.system] })],
);

/** One row per kind of error, however often it happens. */
export const errorGroups = p.pgTable(
  "error_groups",
  {
    id: p.uuid("id").primaryKey().defaultRandom(),
    fingerprint: p.text("fingerprint").notNull().unique(),
    source: p.text("source", { enum: ["game", "app", "api"] }).notNull(),
    code: p.text("code").notNull(),
    name: p.text("name").notNull(),
    /** From the first report, or the first one that had a message. */
    message: p.text("message").notNull(),
    stack: p.text("stack").notNull(),
    status: p
      .text("status", { enum: ["open", "fixed", "ignored"] })
      .notNull()
      .default("open"),
    /** The newest release when it was marked as fixed: only a later one opens it again. */
    fixedAfter: p.text("fixed_after"),
    lastSeenAt: p.timestamp("last_seen_at").notNull(),
    returnedAt: p.timestamp("returned_at"),
    /** Empty until an email about it went out, and again when it comes back. */
    notifiedAt: p.timestamp("notified_at"),
    ...timestampColumns,
  },
  (table) => [p.index("error_groups_last_seen_at_index").on(table.lastSeenAt)],
);

export const errorDailyCounts = p.pgTable(
  "error_daily_counts",
  {
    groupId: p
      .uuid("group_id")
      .notNull()
      .references(() => errorGroups.id, { onDelete: "cascade", onUpdate: "cascade" }),
    day: p.date("day").notNull(),
    version: p.text("version").notNull(),
    system: p.text("system").notNull(),
    count: p.integer("count").notNull(),
  },
  (table) => [p.primaryKey({ columns: [table.groupId, table.day, table.version, table.system] })],
);
