'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Users,
  Search,
  Filter,
  UserCheck,
  UserX,
  RefreshCw,
  Shield,
  ShieldOff,
  ShieldPlus,
  KeyRound,
  Copy,
  Check,
  Phone,
} from 'lucide-react';
import { listAdminUsers, deactivateUser, activateUser, changeUserRole, resetUserPassword } from '@/lib/api/admin';
import { queryKeys } from '@/hooks/queries/keys';
import {
  Button,
  Badge,
  Modal,
  SkeletonCard,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import type { User, UserRole } from '@/types';
import { BotsStoppedCard } from '@/components/admin/BotsStoppedCard';
import { PersonLink } from '@/components/admin/PersonBits';
import { useShowMore, ShowMoreButton } from '@/components/ui/ShowMore';
import { SubTabs, useSubTab } from '@/components/ui/SubTabs';

/* ─── helpers ─────────────────────────────────────────────────────── */

function roleColor(role: UserRole): string {
  if (role === 'admin') return 'bg-red-500/10 text-red-600 border-red-500/20';
  if (role === 'cafe_owner') return 'bg-primary/10 text-primary border-primary/20';
  if (role === 'staff') return 'bg-indigo-500/10 text-indigo-600 border-indigo-500/20';
  return 'bg-surface text-text-secondary border-border';
}

function roleLabel(role: UserRole): string {
  const map: Record<UserRole, string> = {
    admin: 'Admin',
    cafe_owner: 'Owner',
    staff: 'Staff',
    gamer: 'Gamer',
    intern: 'Intern',
  };
  return map[role] ?? role;
}

const ROLE_FILTERS: Array<{ label: string; value: UserRole | 'all' }> = [
  { label: 'All', value: 'all' },
  { label: 'Gamers', value: 'gamer' },
  { label: 'Owners', value: 'cafe_owner' },
  { label: 'Staff', value: 'staff' },
  { label: 'Admins', value: 'admin' },
];

/* ─── page ─────────────────────────────────────────────────────────── */

export default function AdminUsersPage() {
  const queryClient = useQueryClient();

  const [roleFilter, setRoleFilter] = useState<UserRole | 'all'>('all');
  // The search box finds people across ALL accounts (the server does the matching: name, email or phone number).
  // /admin/users?q=98765 (from the admin search box) opens with the search already filled in.
  const searchParams = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [debounced, setDebounced] = useState(search.trim());
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const params = {
    ...(roleFilter !== 'all' ? { role: roleFilter } : {}),
    ...(debounced ? { search: debounced } : {}),
    limit: 50,
  };

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: [...queryKeys.admin.all, 'users', roleFilter, debounced],
    queryFn: () => listAdminUsers(params),
    staleTime: 30_000,
  });

  const users: User[] = data?.items ?? [];

  const page = useShowMore(users, 20, `${roleFilter}|${search}`);
  const [tab, setTab] = useSubTab<'people' | 'bots'>(['people', 'bots'], 'people');

  const deactivateMut = useMutation({
    mutationFn: (userId: string) => deactivateUser(userId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.all }),
  });

  const activateMut = useMutation({
    mutationFn: (userId: string) => activateUser(userId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.all }),
  });

  const promoteMut = useMutation({
    mutationFn: (userId: string) => changeUserRole(userId, 'admin'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.all }),
  });

  const [confirmPromoteId, setConfirmPromoteId] = useState<string | null>(null);

  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [resetReason, setResetReason] = useState('');
  const [resetResult, setResetResult] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const resetPasswordMut = useMutation({
    mutationFn: (vars: { userId: string; reason: string }) => resetUserPassword(vars.userId, vars.reason),
    onSuccess: (res) => {
      setResetResult({ email: res.user.email, password: res.temporaryPassword });
      setResetTarget(null);
      setResetReason('');
    },
  });

  return (
    <div className="flex flex-col gap-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-0.5">
            <h1 className="font-heading text-h2 text-text-primary lg:text-h1">Users</h1>
          </div>
          <p className="text-caption text-text-secondary">
            {debounced ? `${data?.total ?? '—'} match “${debounced}”` : `${data?.total ?? '—'} registered accounts`} · manage access and status.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => refetch()} className="gap-1.5">
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      <SubTabs
        tabs={[{ key: 'people', label: 'People', icon: Users }, { key: 'bots', label: 'Bots stopped', icon: ShieldPlus }]}
        value={tab}
        onChange={setTab}
        label="Users sections"
        idPrefix="users"
        sticky={false}
      />

      {tab === 'bots' && <BotsStoppedCard />}

      {tab === 'people' && (<>
      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-tertiary" />
          <input
            type="text"
            placeholder="Search every account by name, email or phone number…"
            autoFocus={searchParams.get('focus') === '1'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-10 pl-9 pr-4 rounded-xl border border-border bg-surface text-caption text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-border bg-surface p-1 [scrollbar-width:none]">
          <Filter className="ml-1 h-4 w-4 flex-shrink-0 text-text-tertiary" aria-hidden />
          {ROLE_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setRoleFilter(f.value)}
              aria-pressed={roleFilter === f.value}
              className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${
                roleFilter === f.value
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-text-secondary hover:text-text-primary hover:bg-surface-hover'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* States */}
      {isLoading && (
        <div className="flex flex-col gap-3">
          {[1, 2, 3, 4, 5].map((i) => <SkeletonCard key={i} />)}
        </div>
      )}
      {isError && (
        <ErrorState
          title="Failed to load users"
          message={(error as Error)?.message ?? 'Could not retrieve user list.'}
          onRetry={() => refetch()}
        />
      )}
      {!isLoading && !isError && users.length === 0 && (
        <EmptyState
          title="No users found"
          description="Try adjusting your search or role filter."
          icon={<Users className="h-8 w-8 text-text-tertiary" />}
        />
      )}

      {/* User Table (horizontal list — dense) */}
      {!isLoading && !isError && users.length > 0 && (
        <div className="rounded-2xl border border-border overflow-hidden bg-surface">
          {/* Table header */}
          <div className="hidden lg:grid grid-cols-[minmax(0,1fr)_76px_72px_84px_340px] gap-4 px-5 py-2.5 bg-surface-hover text-xs font-semibold text-text-secondary border-b border-border">
            <span>User</span>
            <span>Role</span>
            <span>Joined</span>
            <span>Status</span>
            <span className="text-right">Actions</span>
          </div>

          <div className="divide-y divide-border">
            {page.visible.map((u) => {
              const initials = u.fullName
                ? u.fullName.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()
                : u.email[0].toUpperCase();

              return (
                <div
                  key={u.id}
                  className="px-4 lg:px-5 py-3 flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_76px_72px_84px_340px] gap-2 lg:gap-4 lg:items-center hover:bg-surface-hover transition-colors"
                >
                  {/* User info */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold flex-shrink-0">
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <p className="text-caption font-semibold text-text-primary truncate"><PersonLink id={u.id}>{u.fullName || '—'}</PersonLink></p>
                      <p className="text-[11px] text-text-tertiary truncate">{u.email}</p>
                      {u.phoneNumber ? (
                        <a
                          href={`tel:${u.phoneNumber}`}
                          className="mt-0.5 inline-flex items-center gap-1 text-[12px] font-semibold tabular-nums text-text-primary hover:text-primary"
                        >
                          <Phone className="h-3 w-3" aria-hidden />
                          {u.phoneNumber}
                        </a>
                      ) : (
                        <p className="mt-0.5 text-[11px] text-text-tertiary">No number given</p>
                      )}
                    </div>
                  </div>

                  {/* Role, joined, status: one line on a phone, their own columns from sm up */}
                  <div className="flex flex-wrap items-center gap-2 lg:contents">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wide w-fit ${roleColor(u.role)}`}>
                    {roleLabel(u.role)}
                  </span>

                  {/* Joined */}
                  <span className="text-xs text-text-tertiary whitespace-nowrap">
                    {new Date(u.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' })}
                  </span>

                  {/* Active status */}
                  <Badge variant={u.isActive ? 'success' : 'error'} size="sm">
                    {u.isActive ? 'Active' : 'Suspended'}
                  </Badge>
                  </div>

                  {/* Actions — labeled, not icon-only: a title-only tooltip
                      never shows on a touch device, so a first-time admin
                      on a phone would otherwise have no way to know what
                      these buttons do without risking a click. */}
                  <div className="flex items-center gap-1.5 flex-wrap lg:justify-end">
                    {u.isActive ? (
                      <button
                        type="button"
                        onClick={() => deactivateMut.mutate(u.id)}
                        disabled={deactivateMut.isPending}
                        title="Suspend this account"
                        className="flex items-center gap-1 h-8 px-3 rounded-xl border border-border bg-surface text-xs font-semibold text-text-secondary hover:bg-red-500/10 hover:border-red-500/30 hover:text-red-600 transition-colors disabled:opacity-50 whitespace-nowrap"
                      >
                        <UserX className="h-3.5 w-3.5" />
                        Suspend
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => activateMut.mutate(u.id)}
                        disabled={activateMut.isPending}
                        title="Reactivate this account"
                        className="flex items-center gap-1 h-8 px-3 rounded-xl border border-border bg-surface text-xs font-semibold text-text-secondary hover:bg-emerald-500/10 hover:border-emerald-500/30 hover:text-emerald-600 transition-colors disabled:opacity-50 whitespace-nowrap"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        Reactivate
                      </button>
                    )}
                    {u.role !== 'admin' && (
                      <button
                        type="button"
                        onClick={() => setConfirmPromoteId(u.id)}
                        title="Promote this user to admin — grants full platform access"
                        className="flex items-center gap-1 h-8 px-3 rounded-xl border border-border bg-surface text-xs font-semibold text-text-secondary hover:bg-primary/10 hover:border-primary/30 hover:text-primary transition-colors whitespace-nowrap"
                      >
                        <ShieldPlus className="h-3.5 w-3.5" />
                        Promote
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => { setResetTarget(u); setResetReason(''); }}
                      title="Set a new temporary password — use only when the account is locked out and can't receive a normal reset email"
                      className="flex items-center gap-1 h-8 px-3 rounded-xl border border-border bg-surface text-xs font-semibold text-text-secondary hover:bg-amber-500/10 hover:border-amber-500/30 hover:text-amber-700 transition-colors whitespace-nowrap"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Reset password
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <ShowMoreButton rest={page.rest} step={page.step} onClick={page.more} />
      </>)}

      <Modal
        isOpen={!!confirmPromoteId}
        onClose={() => setConfirmPromoteId(null)}
        title="Promote to admin"
      >
        <div className="flex flex-col gap-4">
          <p className="text-caption text-text-secondary">
            This grants full admin access — every user, café, booking, and payment on the platform.
            Only do this for someone on the KHELO team.
          </p>
          <div className="flex items-center gap-2 justify-end">
            <Button variant="ghost" size="sm" onClick={() => setConfirmPromoteId(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={promoteMut.isPending}
              onClick={() => {
                if (confirmPromoteId) promoteMut.mutate(confirmPromoteId);
                setConfirmPromoteId(null);
              }}
            >
              Confirm promotion
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={!!resetTarget}
        onClose={() => { setResetTarget(null); setResetReason(''); }}
        title="Reset password"
      >
        <div className="flex flex-col gap-4">
          <p className="text-caption text-text-secondary">
            This immediately invalidates <span className="font-semibold text-text-primary">{resetTarget?.email}</span>&apos;s
            current password and any pending self-serve reset link, replacing it with a new one shown to you once.
            Use this only when the account is locked out and its email address can&apos;t receive a normal password-reset
            email — otherwise use the account&apos;s own &ldquo;Forgot password&rdquo; flow instead.
          </p>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-text-secondary">Reason (required, goes in the audit log)</span>
            <textarea
              value={resetReason}
              onChange={(e) => setResetReason(e.target.value)}
              rows={2}
              placeholder="e.g. Onboarding placeholder account, dummy email unreachable, owner locked out"
              className="px-3 py-2 rounded-xl border border-border bg-surface text-caption text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </label>
          {resetPasswordMut.isError && (
            <p className="text-xs text-error">{(resetPasswordMut.error as Error)?.message ?? 'Failed to reset password.'}</p>
          )}
          <div className="flex items-center gap-2 justify-end">
            <Button variant="ghost" size="sm" onClick={() => { setResetTarget(null); setResetReason(''); }}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={!resetReason.trim() || resetPasswordMut.isPending}
              isLoading={resetPasswordMut.isPending}
              onClick={() => {
                if (resetTarget) resetPasswordMut.mutate({ userId: resetTarget.id, reason: resetReason.trim() });
              }}
            >
              Confirm reset
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={!!resetResult}
        onClose={() => { setResetResult(null); setCopied(false); }}
        title="New password generated"
      >
        <div className="flex flex-col gap-4">
          <p className="text-caption text-text-secondary">
            Shown once — this is not stored anywhere and can&apos;t be retrieved again after you close this dialog.
            Hand it off securely (never over an unencrypted channel) to whoever is completing the account handover.
          </p>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-text-secondary">{resetResult?.email}</span>
            <div className="flex items-center gap-2">
              <code className="flex-1 h-10 px-3 rounded-xl border border-border bg-surface-hover text-caption font-mono text-text-primary flex items-center overflow-x-auto">
                {resetResult?.password}
              </code>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  if (resetResult) {
                    navigator.clipboard.writeText(resetResult.password);
                    setCopied(true);
                  }
                }}
                className="gap-1.5 flex-shrink-0"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>
          <Button variant="primary" size="sm" onClick={() => { setResetResult(null); setCopied(false); }}>
            Done
          </Button>
        </div>
      </Modal>
    </div>
  );
}
