import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/solid-router";
import { createMemo, createOptimisticStore, createSignal, For, Show } from "solid-js";
import * as v from "valibot";
import IconCaretRight from "~icons/ph/caret-right-bold";
import IconCheck from "~icons/ph/check-bold";
import IconPlus from "~icons/ph/plus-bold";
import IconUsersThree from "~icons/ph/users-three-fill";
import IconX from "~icons/ph/x-bold";

import ClubBadge from "~/components/club-badge";
import PageHeader from "~/components/page-header";
import QueryBoundary from "~/components/query-boundary";
import Avatar from "~/components/ui/avatar";
import Button from "~/components/ui/button";
import Dialog from "~/components/ui/dialog";
import EmptyState from "~/components/ui/empty-state";
import IconButton from "~/components/ui/icon-button";
import Input from "~/components/ui/input";
import SectionHeading from "~/components/ui/section-heading";
import { createForm, revalidateLogic } from "~/lib/form";
import { t } from "~/lib/i18n";
import { client } from "~/lib/orpc";
import { notify } from "~/lib/toast";

export const Route = createFileRoute("/_auth/clubs/")({
  component: ClubsIndexComponent,
});

function ClubsIndexComponent() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [createClubDialog, setCreateClubDialog] = createSignal(false);

  const clubsQuery = useQuery(() => client.club.getUserClubs.queryOptions());
  const invitesQuery = useQuery(() => client.club.getUserInvites.queryOptions({ refetchInterval: 5000 }));
  /**
   * Invites answered here, hidden right away (optimistic): the mark goes once the request is done, together with
   * the refreshed lists (the mutation waits for them), or brings the invite back if it failed.
   */
  const [answered, setAnswered] = createOptimisticStore<Record<string, true>>({});
  const answer = (clubId: string) =>
    setAnswered((draft) => {
      draft[clubId] = true;
    });
  const invites = createMemo(() => invitesQuery.data.filter((invite) => !answered[invite.clubId]));
  // For the "your clubs" heading, which shouldn't wait for the invites: none until they're there.
  const invitesCount = () => (!invitesQuery.isPending && !invitesQuery.isLoadingError ? invites().length : 0);

  const acceptInviteMutation = useMutation(() =>
    client.club.acceptInvite.mutationOptions({
      onMutate: ({ clubId }) => answer(clubId),
      onError: () => notify({ message: t("error.unknown"), intent: "error" }),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: client.club.key() }),
    }),
  );

  const declineInviteMutation = useMutation(() =>
    client.club.declineInvite.mutationOptions({
      onMutate: ({ clubId }) => answer(clubId),
      onError: () => notify({ message: t("error.unknown"), intent: "error" }),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: client.club.key() }),
    }),
  );

  const createClubMutation = useMutation(() =>
    client.club.createClub.mutationOptions({
      onError: () => notify({ message: t("error.unknown"), intent: "error" }),
      onSuccess: (club) => {
        void queryClient.invalidateQueries({
          queryKey: client.club.key(),
        });
        void navigate({ to: "/clubs/$id", params: { id: club.clubId } });
      },
    }),
  );

  const form = createForm(() => ({
    defaultValues: {
      name: "",
    },
    onSubmit: async ({ value }) => {
      // Awaited so the form stays submitting until the request is done. A failure was already shown (onError).
      await createClubMutation.mutate(value).catch(() => {});
    },
    validationLogic: revalidateLogic(),
    validators: {
      onDynamic: v.object({
        name: v.pipe(
          v.string(),
          v.minLength(3, t("clubs.nameMinLength", { minLength: 3 })),
          v.maxLength(20, t("clubs.nameMaxLength", { maxLength: 20 })),
        ),
      }),
    },
  }));

  const handleAcceptInvite = (clubId: string) => void acceptInviteMutation.mutate({ clubId });
  const handleDeclineInvite = (clubId: string) => void declineInviteMutation.mutate({ clubId });

  const hasClubs = () => !clubsQuery.isPending && !clubsQuery.isLoadingError && clubsQuery.data.length > 0;

  return (
    <main class="mx-auto flex w-full max-w-md grow flex-col px-6 pt-4 pb-8">
      <PageHeader
        title={t("clubs.title")}
        action={
          // The empty state has its own button; one "create" on screen at a time.
          <Show when={hasClubs()}>
            <IconButton intent="gradient" label={t("clubs.create")} onClick={() => setCreateClubDialog(true)}>
              <IconPlus />
            </IconButton>
          </Show>
        }
      />

      {/* Invites are an extra: nothing while they load, and the clubs below don't wait for them. */}
      <QueryBoundary fallback={null} error={t("clubs.invitesLoadFailed")}>
        <Show when={invites().length > 0}>
          <section class="mb-6 flex flex-col gap-2">
            <SectionHeading count={invites().length}>{t("clubs.invites")}</SectionHeading>
            <For each={invites()} keyed={(invite) => invite.clubId}>
              {(invite) => (
                <div class="flex flex-col gap-3 rounded-[14px] bg-white/7 p-3">
                  <div class="flex items-center gap-3">
                    <ClubBadge name={invite().club?.name ?? ""} />
                    <div class="flex min-w-0 flex-col">
                      <span class="truncate text-[17px] font-bold">{invite().club?.name}</span>
                      <span class="truncate text-sm text-white/60">
                        {t("clubs.invitedBy", { username: invite().inviter?.username || "" })}
                      </span>
                    </div>
                  </div>
                  <div class="grid grid-cols-2 gap-2">
                    <Button type="button" onClick={() => handleDeclineInvite(invite().clubId)}>
                      <IconX />
                      {t("clubs.decline")}
                    </Button>
                    <Button type="button" intent="gradient" onClick={() => handleAcceptInvite(invite().clubId)}>
                      <IconCheck />
                      {t("clubs.accept")}
                    </Button>
                  </div>
                </div>
              )}
            </For>
          </section>
        </Show>
      </QueryBoundary>

      <QueryBoundary fallback={<ClubsPlaceholder />} error={t("clubs.loadFailed")}>
        <Show
          when={clubsQuery.data.length > 0}
          fallback={
            <EmptyState
              icon={<IconUsersThree />}
              accent
              title={t("clubs.noClubs")}
              description={t("clubs.noClubsDescription")}
              action={
                <Button intent="gradient" onClick={() => setCreateClubDialog(true)}>
                  <IconPlus />
                  {t("clubs.create")}
                </Button>
              }
            />
          }
        >
          <section class="flex flex-col gap-2">
            <Show when={invitesCount() > 0}>
              <SectionHeading>{t("clubs.yourClubs")}</SectionHeading>
            </Show>
            <For each={clubsQuery.data}>
              {(club) => (
                <Link
                  to="/clubs/$id"
                  params={{ id: club.id }}
                  class="flex min-h-16 items-center gap-3 rounded-[14px] bg-white/7 p-3 transition-colors hover:bg-white/10"
                >
                  <ClubBadge name={club.name} />
                  <div class="flex min-w-0 grow flex-col">
                    <span class="truncate text-[17px] font-bold">{club.name}</span>
                    <span class="text-sm text-white/60">
                      {club.members.length === 1
                        ? t("clubs.membersOne", { count: club.members.length })
                        : t("clubs.membersOther", { count: club.members.length })}
                    </span>
                  </div>
                  <div class="flex shrink-0 -space-x-2">
                    <For each={club.members.slice(0, 3)}>
                      {(member) => (
                        <Show when={member.user}>
                          {(user) => (
                            // The ring only separates overlapping avatars; a lone avatar looks like everywhere else.
                            <Avatar
                              user={user()}
                              size="sm"
                              class={club.members.length > 1 ? "rounded-full ring-2 ring-black/30" : undefined}
                            />
                          )}
                        </Show>
                      )}
                    </For>
                  </div>
                  <IconCaretRight class="shrink-0 text-white/40" />
                </Link>
              )}
            </For>
          </section>
        </Show>
      </QueryBoundary>

      <Show when={createClubDialog()}>
        <Dialog onClose={() => setCreateClubDialog(false)} title={t("clubs.create")}>
          <form
            class="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void form.handleSubmit();
            }}
          >
            <form.Field name="name">
              {(field) => (
                <Input
                  label={t("clubs.name")}
                  name={field().name}
                  value={field().state.value}
                  onBlur={field().handleBlur}
                  onInput={(e) => field().handleChange(e.currentTarget.value)}
                  errorMessage={field().state.meta.errors?.[0]?.message}
                  autofocus
                />
              )}
            </form.Field>
            <form.Subscribe
              selector={(state) => ({
                canSubmit: state.canSubmit,
                isSubmitting: state.isSubmitting,
              })}
            >
              {(state) => (
                <Button type="submit" class="w-full" intent="gradient" loading={state().isSubmitting}>
                  {t("clubs.create")}
                </Button>
              )}
            </form.Subscribe>
          </form>
        </Dialog>
      </Show>
    </main>
  );
}

function ClubsPlaceholder() {
  return (
    <div class="flex flex-col gap-2" aria-hidden="true">
      <div class="h-16 animate-pulse rounded-[14px] bg-white/7" />
      <div class="h-16 animate-pulse rounded-[14px] bg-white/7" />
    </div>
  );
}
