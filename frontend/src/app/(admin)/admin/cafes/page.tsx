'use client';
import { useSearchParams } from 'next/navigation';

import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import {
  Store,
  Search,
  Filter,
  MapPin,
  Users,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  RefreshCw,
  Eye,
  PauseCircle,
  ChevronRight,
  Trash2,
  Pencil,
} from 'lucide-react';
import { listAdminCafes, suspendCafe, reactivateCafe, updateCafeDescriptionAdmin, updateCafeLocationAdmin, goLiveCafe, deleteCafe, updateApproxListing } from '@/lib/api/admin';
import { PerformanceTab } from './PerformanceTab';
import { CafeEditSheet } from '@/components/admin/CafeEditSheet';
import { queryKeys } from '@/hooks/queries/keys';
import {
  Button,
  Badge,
  Card,
  CardContent,
  Modal,
  Input,
  Textarea,
  SkeletonCard,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useShowMore, ShowMoreButton } from '@/components/ui/ShowMore';
import { SubTabs } from '@/components/ui/SubTabs';
import type { AdminCafe, VerificationStatus } from '@/types';

/* ─── helpers ─────────────────────────────────────────────────────── */

function statusVariant(
  s: VerificationStatus,
  isLeadListing?: boolean,
): 'success' | 'warning' | 'error' | 'default' {
  if (s === 'verified') return isLeadListing ? 'warning' : 'success';
  if (s === 'pending') return 'warning';
  if (s === 'changes_requested') return 'warning';
  if (s === 'rejected') return 'error';
  if (s === 'suspended') return 'error';
  return 'default';
}

/** Live or about-to-be-live café whose city has no other live café — usually
 *  an area ("Kukatpally") typed as the city, which hides it from city lists. */
function isLoneCity(c: AdminCafe): boolean {
  return c.cityLiveCafes === 0 && c.verificationStatus !== 'rejected' && c.verificationStatus !== 'suspended';
}

function statusLabel(s: VerificationStatus, isLeadListing?: boolean): string {
  if (s === 'verified' && isLeadListing) return 'Booking Soon';
  const map: Record<VerificationStatus, string> = {
    verified: 'Live',
    pending: 'Pending',
    changes_requested: 'Changes Requested',
    rejected: 'Rejected',
    suspended: 'Suspended',
  };
  return map[s] ?? s;
}

const STATUS_FILTERS: Array<{ label: string; value: VerificationStatus | 'all' }> = [
  { label: 'All', value: 'all' },
  { label: 'Live', value: 'verified' },
  { label: 'Pending', value: 'pending' },
  { label: 'Changes Requested', value: 'changes_requested' },
  { label: 'Rejected', value: 'rejected' },
  { label: 'Suspended', value: 'suspended' },
];

/* ─── page ─────────────────────────────────────────────────────────── */

export default function AdminCafesPage() {
  const queryClient = useQueryClient();

  const [activeCafesTab, setActiveCafesTab] = useState<'all' | 'performance'>('all');
  const [statusFilter, setStatusFilter] = useState<VerificationStatus | 'all'>('all');
  const searchParams = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [selectedCafe, setSelectedCafe] = useState<AdminCafe | null>(null);
  const [isSuspendModalOpen, setIsSuspendModalOpen] = useState(false);
  const [suspendReason, setSuspendReason] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [suspendError, setSuspendError] = useState<string | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState('');
  const [descriptionSaved, setDescriptionSaved] = useState(false);
  const [descriptionError, setDescriptionError] = useState<string | null>(null);
  const [locationDraft, setLocationDraft] = useState({ city: '', area: '' });
  const [locationSaved, setLocationSaved] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [hoursDraft, setHoursDraft] = useState({ open: '', close: '' });
  const [approxSaved, setApproxSaved] = useState(false);
  const [approxError, setApproxError] = useState<string | null>(null);

  // Re-sync the draft whenever a different café is opened, so switching
  // cafés doesn't leak the previous one's unsaved edit into the new form.
  useEffect(() => {
    setDescriptionDraft(selectedCafe?.description ?? '');
    setDescriptionSaved(false);
    setDescriptionError(null);
    setLocationDraft({ city: selectedCafe?.city ?? '', area: selectedCafe?.addressLine2 ?? '' });
    setLocationSaved(false);
    setLocationError(null);
    setDeleteConfirmName('');
    setDeleteError(null);
    setPriceDrafts(Object.fromEntries((selectedCafe?.tiers ?? []).map((t) => [t.id, String(t.pricePerHour)])));
    setHoursDraft({
      open: (selectedCafe?.openingTime ?? '').slice(0, 5),
      close: (selectedCafe?.closingTime ?? '').slice(0, 5),
    });
    setApproxSaved(false);
    setApproxError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCafe?.id]);

  const params = {
    ...(statusFilter !== 'all' ? { verificationStatus: statusFilter } : {}),
    limit: 50,
  };

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: [...queryKeys.admin.all, 'cafes', statusFilter],
    queryFn: () => listAdminCafes(params),
    staleTime: 30_000,
  });

  const cafes = (data?.items ?? []).filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.city?.toLowerCase().includes(q) ||
      c.owner?.email?.toLowerCase().includes(q) ||
      c.owner?.fullName?.toLowerCase().includes(q)
    );
  });
  const page = useShowMore(cafes, 12, `${statusFilter}|${search}`);

  const suspendMutation = useMutation({
    mutationFn: ({ cafeId, reason }: { cafeId: string; reason: string }) =>
      suspendCafe(cafeId, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.all });
      setIsSuspendModalOpen(false);
      setSelectedCafe(null);
      setSuspendReason('');
      setSuspendError(null);
    },
    onError: (err) => {
      setSuspendError((err as Error)?.message ?? 'Failed to suspend café. Please try again.');
    },
  });

  const reactivateMutation = useMutation({
    mutationFn: (cafeId: string) => reactivateCafe(cafeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.all });
      setSelectedCafe(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ cafeId, confirmName }: { cafeId: string; confirmName: string }) =>
      deleteCafe(cafeId, confirmName),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.all });
      setIsDeleteModalOpen(false);
      setSelectedCafe(null);
      setDeleteConfirmName('');
      setDeleteError(null);
    },
    onError: (err) => {
      setDeleteError((err as Error)?.message ?? 'Failed to delete café. Please try again.');
    },
  });

  const goLiveMutation = useMutation({
    mutationFn: (cafeId: string) => goLiveCafe(cafeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.all });
      setSelectedCafe(null);
    },
    onError: (err) => {
      window.alert((err as Error)?.message ?? 'Failed to go live. Please try again.');
    },
  });

  const descriptionMutation = useMutation({
    mutationFn: ({ cafeId, description }: { cafeId: string; description: string }) =>
      updateCafeDescriptionAdmin(cafeId, description),
    onSuccess: (_, { description }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.all });
      setSelectedCafe((prev) => (prev ? { ...prev, description } : prev));
      setDescriptionSaved(true);
      setDescriptionError(null);
      setTimeout(() => setDescriptionSaved(false), 2500);
    },
    onError: (err) => {
      setDescriptionError((err as Error)?.message ?? 'Failed to update description. Please try again.');
    },
  });

  const locationMutation = useMutation({
    mutationFn: ({ cafeId, city, area }: { cafeId: string; city: string; area: string }) =>
      updateCafeLocationAdmin(cafeId, { city, area }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.all });
      // cityLiveCafes is recounted on the refetch; until then don't keep the warning up.
      setSelectedCafe((prev) => (prev ? { ...prev, city: res.city, state: res.state, addressLine2: res.addressLine2, cityLiveCafes: undefined } : prev));
      setLocationSaved(true);
      setLocationError(null);
      setTimeout(() => setLocationSaved(false), 2500);
    },
    onError: (err) => {
      setLocationError((err as Error)?.message ?? 'Failed to update the city. Please try again.');
    },
  });

  const approxMutation = useMutation({
    mutationFn: (cafeId: string) =>
      updateApproxListing(cafeId, {
        tiers: Object.entries(priceDrafts)
          .map(([tierId, v]) => ({ tierId, pricePerHour: Number(v) }))
          .filter((t) => Number.isFinite(t.pricePerHour) && t.pricePerHour > 0),
        ...(hoursDraft.open && hoursDraft.close ? { openingTime: hoursDraft.open, closingTime: hoursDraft.close } : {}),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.all });
      setSelectedCafe((prev) =>
        prev
          ? {
              ...prev,
              tiers: prev.tiers.map((t) => ({ ...t, pricePerHour: res.tiers.find((x) => x.id === t.id)?.pricePerHour ?? t.pricePerHour })),
              openingTime: res.openingTime ?? prev.openingTime,
              closingTime: res.closingTime ?? prev.closingTime,
            }
          : prev,
      );
      setApproxSaved(true);
      setApproxError(null);
      setTimeout(() => setApproxSaved(false), 2500);
    },
    onError: (err) => setApproxError((err as Error)?.message ?? 'Failed to save. Please try again.'),
  });

  return (
    <div className="flex flex-col gap-6 pb-12">
      <SubTabs
        tabs={[{ key: 'all', label: 'All cafés', icon: Store }, { key: 'performance', label: 'Performance' }]}
        value={activeCafesTab}
        onChange={setActiveCafesTab}
        label="Cafés sections"
        idPrefix="cafes"
        sticky={false}
      />

      {activeCafesTab === 'performance' ? (
        <PerformanceTab />
      ) : (
        <>
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-0.5">
            <h1 className="font-heading text-h2 text-text-primary lg:text-h1">All cafés</h1>
          </div>
          <p className="text-caption text-text-secondary">
            {data?.total ?? '—'} venues total · manage status, suspend or reactivate.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => refetch()} className="gap-1.5">
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-tertiary" />
          <input
            type="text"
            placeholder="Search by name, city, owner name or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-10 pl-9 pr-4 rounded-xl border border-border bg-surface text-caption text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        {/* Status filter tabs */}
        <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-border bg-surface p-1 [scrollbar-width:none]">
          <Filter className="ml-1 h-4 w-4 flex-shrink-0 text-text-tertiary" aria-hidden />
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setStatusFilter(f.value)}
              className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${
                statusFilter === f.value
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
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => <SkeletonCard key={i} />)}
        </div>
      )}

      {isError && (
        <ErrorState
          title="Failed to load cafés"
          message={(error as Error)?.message ?? 'Could not retrieve café list.'}
          onRetry={() => refetch()}
        />
      )}

      {!isLoading && !isError && cafes.length === 0 && (
        <EmptyState
          title="No cafés found"
          description="Try adjusting your search or filter."
          icon={<Store className="h-8 w-8 text-text-tertiary" />}
        />
      )}

      {/* Café Grid */}
      {!isLoading && !isError && cafes.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {page.visible.map((cafe) => (
            <Card key={cafe.id} elevation="resting" className="overflow-hidden hover:border-primary/30 transition-colors">
              <CardContent className="flex flex-col gap-2.5 p-4">
                {/* Top row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-heading text-h3 text-text-primary truncate">{cafe.name}</h3>
                    <div className="flex items-center gap-1 text-xs text-text-secondary mt-0.5">
                      <MapPin className="h-3 w-3 flex-shrink-0" />
                      <span className="truncate">{cafe.city}, {cafe.state}</span>
                    </div>
                    {isLoneCity(cafe) && (
                      <p className="mt-1 text-xs font-semibold text-amber-600">
                        No other live café in &ldquo;{cafe.city}&rdquo;. Area typed as the city?
                      </p>
                    )}
                  </div>
                  <Badge variant={statusVariant(cafe.verificationStatus, cafe.isLeadListing)} size="sm" className="flex-shrink-0">
                    {statusLabel(cafe.verificationStatus, cafe.isLeadListing)}
                  </Badge>
                </div>

                {/* Meta row */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
                  <span className="flex items-center gap-1">
                    <Users className="h-3 w-3" />
                    {cafe.totalSeats ?? '—'} stations
                  </span>
                  {cafe.owner && (
                    <span className="truncate">
                      Owner: <span className="font-semibold text-text-primary">{cafe.owner.fullName || cafe.owner.email}</span>
                    </span>
                  )}
                  {cafe.tiers && cafe.tiers.length > 0 && (
                    <span>{cafe.tiers.length} tier{cafe.tiers.length > 1 ? 's' : ''}</span>
                  )}
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSelectedCafe(cafe)}
                    className="flex-1 flex items-center justify-center gap-1.5 h-8 rounded-xl border border-border bg-surface text-xs font-semibold text-text-primary hover:bg-surface-hover transition-colors"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Details
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditId(cafe.id)}
                    className="flex-1 flex items-center justify-center gap-1.5 h-8 rounded-xl border border-border bg-surface text-xs font-semibold text-text-primary hover:bg-surface-hover transition-colors"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>

                  {cafe.verificationStatus === 'verified' && cafe.isLeadListing && (
                    <button
                      type="button"
                      onClick={() => goLiveMutation.mutate(cafe.id)}
                      disabled={goLiveMutation.isPending}
                      className="flex items-center gap-1 h-8 px-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 text-xs font-semibold text-emerald-600 hover:bg-emerald-500/15 transition-colors whitespace-nowrap disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Go Live
                    </button>
                  )}

                  {cafe.verificationStatus === 'verified' && !cafe.isLeadListing && (
                    <button
                      type="button"
                      onClick={() => { setSelectedCafe(cafe); setIsSuspendModalOpen(true); }}
                      className="flex items-center gap-1 h-8 px-3 rounded-xl border border-amber-500/30 bg-amber-500/5 text-xs font-semibold text-amber-600 hover:bg-amber-500/15 transition-colors whitespace-nowrap"
                    >
                      <PauseCircle className="h-3.5 w-3.5" />
                      Suspend
                    </button>
                  )}

                  {(cafe.verificationStatus === 'rejected' || cafe.verificationStatus === 'suspended') && (
                    <button
                      type="button"
                      onClick={() => reactivateMutation.mutate(cafe.id)}
                      disabled={reactivateMutation.isPending}
                      className="flex items-center gap-1 h-8 px-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 text-xs font-semibold text-emerald-600 hover:bg-emerald-500/15 transition-colors whitespace-nowrap disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Reactivate
                    </button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
        <ShowMoreButton rest={page.rest} step={page.step} onClick={page.more} />

      {/* Detail Modal */}
      <Modal
        isOpen={!!selectedCafe && !isSuspendModalOpen && !isDeleteModalOpen}
        onClose={() => setSelectedCafe(null)}
        title={selectedCafe?.name ?? 'Café Details'}
        description={`${selectedCafe?.city}, ${selectedCafe?.state} · ${statusLabel(selectedCafe?.verificationStatus ?? 'pending', selectedCafe?.isLeadListing)}`}
      >
        {selectedCafe && (
          <div className="flex flex-col gap-4 max-h-[60vh] overflow-y-auto">
            {/* Owner */}
            {selectedCafe.owner && (
              <div className="p-3 rounded-xl bg-surface-hover">
                <h4 className="font-semibold text-caption mb-2">Owner</h4>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div><span className="text-text-tertiary">Name: </span>{selectedCafe.owner.fullName}</div>
                  <div><span className="text-text-tertiary">Email: </span>{selectedCafe.owner.email}</div>
                  <div><span className="text-text-tertiary">Phone: </span>{selectedCafe.owner.phoneNumber ?? '—'}</div>
                </div>
              </div>
            )}

            {/* Business Identity */}
            <div className="p-3 rounded-xl bg-surface-hover">
              <h4 className="font-semibold text-caption mb-2">Business Identity</h4>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="col-span-2"><span className="text-text-tertiary">Address: </span>{[selectedCafe.addressLine1, selectedCafe.addressLine2, selectedCafe.city].filter(Boolean).join(', ')} {selectedCafe.pincode}</div>
                <div><span className="text-text-tertiary">Phone: </span>{selectedCafe.phoneNumber ?? '—'}</div>
                <div><span className="text-text-tertiary">Email: </span>{selectedCafe.email ?? '—'}</div>
                <div><span className="text-text-tertiary">Hours: </span>{selectedCafe.openingTime ?? '—'} – {selectedCafe.closingTime ?? '—'}</div>
                <div><span className="text-text-tertiary">Stations: </span>{selectedCafe.totalSeats ?? '—'}</div>
              </div>
            </div>

            {/* Approx prices & hours — Booking-soon cafés only; a live café sets its own. */}
            {selectedCafe.isLeadListing && (
              <div className="p-3 rounded-xl bg-surface-hover">
                <h4 className="font-semibold text-caption">Approx prices &amp; hours</h4>
                <p className="mb-2 text-xs text-text-secondary">
                  From research. Shown to players as &ldquo;(approx)&rdquo; until the café goes live and sets its own.
                </p>
                {approxError && (
                  <div className="mb-2 rounded-lg bg-error/10 border border-error/20 p-2 text-xs text-error">{approxError}</div>
                )}
                <div className="flex flex-col gap-2">
                  {(selectedCafe.tiers ?? []).length === 0 && (
                    <p className="text-xs text-text-secondary">No setups on this listing yet.</p>
                  )}
                  {(selectedCafe.tiers ?? []).map((t) => (
                    <label key={t.id} className="flex items-center justify-between gap-3 text-xs">
                      <span className="min-w-0 truncate text-text-primary">{t.name}</span>
                      <span className="flex items-center gap-1 text-text-secondary">
                        ₹
                        <input
                          type="number"
                          min={1}
                          inputMode="numeric"
                          value={priceDrafts[t.id] ?? ''}
                          onChange={(e) => setPriceDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                          aria-label={`${t.name} approx price per hour`}
                          className="w-20 min-h-[32px] rounded-lg border border-border bg-card px-2 text-xs text-text-primary"
                        />
                        /hr
                      </span>
                    </label>
                  ))}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                    Hours
                    <input
                      type="time"
                      value={hoursDraft.open}
                      onChange={(e) => setHoursDraft((h) => ({ ...h, open: e.target.value }))}
                      aria-label="Opening time"
                      className="min-h-[32px] rounded-lg border border-border bg-card px-2 text-xs text-text-primary"
                    />
                    to
                    <input
                      type="time"
                      value={hoursDraft.close}
                      onChange={(e) => setHoursDraft((h) => ({ ...h, close: e.target.value }))}
                      aria-label="Closing time"
                      className="min-h-[32px] rounded-lg border border-border bg-card px-2 text-xs text-text-primary"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-3 mt-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    isLoading={approxMutation.isPending}
                    loadingText="Saving..."
                    onClick={() => approxMutation.mutate(selectedCafe.id)}
                  >
                    Save prices &amp; hours
                  </Button>
                  {approxSaved && (
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Saved
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* City — customers browse by city, so it must be the city, not the area. */}
            <div className="p-3 rounded-xl bg-surface-hover">
              <h4 className="font-semibold text-caption">City</h4>
              <p className="mb-2 text-xs text-text-secondary">
                {isLoneCity(selectedCafe)
                  ? `No other live café is in "${selectedCafe.city}", so players browsing a city list won't see this one. If it's an area, put the city here and the area below.`
                  : 'The city players browse by. The area shows on the café page. The web address does not change.'}
              </p>
              {locationError && (
                <div className="mb-2 rounded-lg bg-error/10 border border-error/20 p-2 text-xs text-error">{locationError}</div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  label="City"
                  value={locationDraft.city}
                  onChange={(e) => setLocationDraft((d) => ({ ...d, city: e.target.value }))}
                  placeholder="Hyderabad"
                />
                <Input
                  label="Area (Address Line 2)"
                  value={locationDraft.area}
                  onChange={(e) => setLocationDraft((d) => ({ ...d, area: e.target.value }))}
                  placeholder="Kukatpally"
                />
              </div>
              <div className="flex items-center gap-3 mt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  isLoading={locationMutation.isPending}
                  loadingText="Saving..."
                  disabled={
                    locationDraft.city.trim().length < 2 ||
                    (locationDraft.city.trim() === selectedCafe.city && locationDraft.area.trim() === (selectedCafe.addressLine2 ?? '').trim())
                  }
                  onClick={() => locationMutation.mutate({ cafeId: selectedCafe.id, city: locationDraft.city.trim(), area: locationDraft.area.trim() })}
                >
                  Save city
                </Button>
                {locationSaved && (
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Saved
                  </span>
                )}
              </div>
            </div>

            {/* Description */}
            <div className="p-3 rounded-xl bg-surface-hover">
              <h4 className="font-semibold text-caption mb-2">Description</h4>
              {descriptionError && (
                <div className="mb-2 rounded-lg bg-error/10 border border-error/20 p-2 text-xs text-error">{descriptionError}</div>
              )}
              <Textarea
                value={descriptionDraft}
                onChange={(e) => setDescriptionDraft(e.target.value)}
                rows={4}
                maxLength={5000}
                placeholder="No description set."
              />
              <div className="flex items-center gap-3 mt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  isLoading={descriptionMutation.isPending}
                  loadingText="Saving..."
                  disabled={descriptionDraft === (selectedCafe.description ?? '')}
                  onClick={() => descriptionMutation.mutate({ cafeId: selectedCafe.id, description: descriptionDraft })}
                >
                  Save description
                </Button>
                {descriptionSaved && (
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Saved
                  </span>
                )}
              </div>
            </div>

            {/* Documents */}
            <div className="p-3 rounded-xl bg-surface-hover">
              <h4 className="font-semibold text-caption mb-2">Verification Documents</h4>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div><span className="text-text-tertiary">PAN: </span>{selectedCafe.businessPan ?? 'Not provided'}</div>
                <div><span className="text-text-tertiary">GSTIN: </span>{selectedCafe.gstin ?? 'Not provided'}</div>
                <div className="col-span-2">
                  <span className="text-text-tertiary">Legal Doc: </span>
                  {selectedCafe.legalDocumentUrl
                    ? <a href={selectedCafe.legalDocumentUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline">View</a>
                    : 'Not provided'}
                </div>
              </div>
            </div>

            {/* Payout */}
            <div className="p-3 rounded-xl bg-surface-hover">
              <h4 className="font-semibold text-caption mb-2">Payout Account</h4>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div><span className="text-text-tertiary">Holder: </span>{selectedCafe.accountHolderName ?? '—'}</div>
                <div><span className="text-text-tertiary">Account: </span>{selectedCafe.bankAccountNumber ? `••••${selectedCafe.bankAccountNumber.slice(-4)}` : '—'}</div>
                <div><span className="text-text-tertiary">IFSC: </span>{selectedCafe.bankIfsc ?? '—'}</div>
              </div>
            </div>

            {/* Tiers */}
            {selectedCafe.tiers && selectedCafe.tiers.length > 0 && (
              <div className="p-3 rounded-xl bg-surface-hover">
                <h4 className="font-semibold text-caption mb-2">Hardware Tiers ({selectedCafe.tiers.length})</h4>
                <div className="flex flex-col gap-1.5">
                  {selectedCafe.tiers.map((t) => (
                    <div key={t.id} className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-text-primary">{t.name}</span>
                      <span className="text-text-tertiary">{t.totalSeats} seats · ₹{t.pricePerHour}/hr</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Rejection reason if any */}
            {selectedCafe.rejectionReason && (
              <div className="p-3 rounded-xl bg-red-500/5 border border-red-500/20">
                <h4 className="font-semibold text-caption text-red-600 mb-1">Rejection Reason</h4>
                <p className="text-xs text-text-secondary">{selectedCafe.rejectionReason}</p>
              </div>
            )}

            {/* Danger zone — permanent delete, for test/duplicate cafés only.
                The server refuses this outright if the café has any booking,
                so this stays available regardless of status rather than
                trying to predict that client-side. */}
            <div className="p-3 rounded-xl bg-red-500/5 border border-red-500/20 flex items-center justify-between gap-3">
              <div>
                <h4 className="font-semibold text-caption text-red-600">Danger Zone</h4>
                <p className="text-xs text-text-secondary">Permanently delete this café. Only works if it has zero bookings — use Suspend for anything with real history.</p>
              </div>
              <button
                type="button"
                onClick={() => setIsDeleteModalOpen(true)}
                className="flex items-center gap-1.5 h-8 px-3 rounded-xl border border-red-500/30 bg-red-500/5 text-xs font-semibold text-red-600 hover:bg-red-500/15 transition-colors whitespace-nowrap flex-shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
          </div>
        )}
      </Modal>

      <CafeEditSheet cafeId={editId} onClose={() => setEditId(null)} />

      {/* Suspend Modal */}
      <Modal
        isOpen={isSuspendModalOpen}
        onClose={() => { setIsSuspendModalOpen(false); setSuspendReason(''); setSuspendError(null); }}
        title={`Suspend: ${selectedCafe?.name}`}
        description="This café will be immediately removed from the marketplace. Provide a reason."
        footer={
          <div className="flex items-center justify-end gap-3">
            <Button variant="ghost" onClick={() => { setIsSuspendModalOpen(false); setSuspendReason(''); setSuspendError(null); }}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              isLoading={suspendMutation.isPending}
              loadingText="Suspending…"
              disabled={suspendReason.trim().length < 10}
              onClick={() => {
                if (selectedCafe) {
                  suspendMutation.mutate({ cafeId: selectedCafe.id, reason: suspendReason });
                }
              }}
            >
              <AlertTriangle className="h-4 w-4 mr-1.5" />
              Confirm Suspension
            </Button>
          </div>
        }
      >
        {suspendError && (
          <p className="text-xs text-error mb-2">{suspendError}</p>
        )}
        <Textarea
          label="Suspension Reason *"
          placeholder="e.g. Multiple verified customer complaints about fraudulent charges…"
          value={suspendReason}
          onChange={(e) => setSuspendReason(e.target.value)}
          required
        />
        <p className={`text-xs mt-1 ${suspendReason.trim().length < 10 ? 'text-text-tertiary' : 'text-emerald-600'}`}>
          Minimum 10 characters — {suspendReason.trim().length}/10
        </p>
      </Modal>

      {/* Delete Modal — permanent, so it gets its own typed-confirmation gate
          rather than just a click, unlike Suspend (which is reversible via
          Reactivate). */}
      <Modal
        isOpen={isDeleteModalOpen}
        onClose={() => { setIsDeleteModalOpen(false); setDeleteConfirmName(''); setDeleteError(null); }}
        title={`Delete: ${selectedCafe?.name}`}
        description="This permanently removes the café and everything attached to it (tiers, photos, waitlist, promotions). This cannot be undone. Cafés with any booking are refused automatically."
        footer={
          <div className="flex items-center justify-end gap-3">
            <Button variant="ghost" onClick={() => { setIsDeleteModalOpen(false); setDeleteConfirmName(''); setDeleteError(null); }}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              isLoading={deleteMutation.isPending}
              loadingText="Deleting…"
              disabled={!selectedCafe || deleteConfirmName !== selectedCafe.name}
              onClick={() => {
                if (selectedCafe) {
                  deleteMutation.mutate({ cafeId: selectedCafe.id, confirmName: deleteConfirmName });
                }
              }}
            >
              <Trash2 className="h-4 w-4 mr-1.5" />
              Permanently Delete
            </Button>
          </div>
        }
      >
        {deleteError && (
          <p className="text-xs text-error mb-2">{deleteError}</p>
        )}
        <label className="text-xs font-semibold text-text-secondary">
          Type the café name (<span className="font-mono text-text-primary">{selectedCafe?.name}</span>) to confirm
        </label>
        <input
          type="text"
          value={deleteConfirmName}
          onChange={(e) => setDeleteConfirmName(e.target.value)}
          placeholder={selectedCafe?.name}
          className="w-full h-10 mt-1.5 px-3 rounded-xl border border-border bg-surface text-caption text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-error/40"
        />
      </Modal>
        </>
      )}
    </div>
  );
}
