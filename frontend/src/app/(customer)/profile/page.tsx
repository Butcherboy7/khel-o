'use client';

import { PersonalisedSwitch } from '@/components/profile/PersonalisedSwitch';
import { TournamentPassCards } from '@/components/customer/TournamentPassCards';
import { canonicalCity } from '@/lib/cityMatch';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { updateMe, changePassword } from '@/lib/api/auth';
import { apiClient } from '@/lib/api/client';
import { SpecialAccessBadge, OG_BADGE_NAME } from '@/components/customer/SpecialAccessBadge';
import { OgBadgeSheet } from '@/components/customer/OgBadgeSheet';
import { HelperEmblem, isHelperBadgeKey } from '@/components/customer/HelperEmblem';
import { PhoneCaptureCard } from '@/components/layout/PhoneNumberPrompt';
import { InviteCard } from '@/components/customer/InviteCard';
import { useChallengeNudge } from '@/lib/challengeNudge';
import {
  Avatar,
  Card,
  CardContent,
  Button,
  Badge,
  Modal,
  Input,
} from '@/components/ui';
import {
  User,
  Mail,
  Phone,
  Store,
  LogOut,
  ChevronRight,
  ShieldCheck,
  Ticket,
  MapPin,
  Calendar,
  Sparkles,
  Edit3,
  CheckCircle2,
  Gamepad2,
  Cpu,
  Users,
  LifeBuoy,
  Trash2,
  KeyRound,
  Lock,
  Swords,
  Info,
} from 'lucide-react';

import { AppInstallAndAlerts } from '@/components/customer/AppInstallAndAlerts';

const CITIES = ['Hyderabad', 'Bengaluru', 'Mumbai', 'Delhi', 'Pune', 'Chennai'];

// Fixed, code-defined activity taxonomy (mirrors backend GAMING_ACTIVITIES /
// NON_GAMING_ACTIVITIES in app/models/user.py) -- adding a new activity is a
// one-line change here, no migration needed.
const ACTIVITY_OPTIONS: { value: string; label: string; isGaming: boolean }[] = [
  { value: 'pc_gaming', label: 'PC Gaming', isGaming: true },
  { value: 'ps5', label: 'PS5', isGaming: true },
  { value: 'xbox', label: 'Xbox', isGaming: true },
  { value: 'nintendo_switch', label: 'Nintendo Switch', isGaming: true },
  { value: 'snooker', label: 'Snooker', isGaming: false },
  { value: 'eight_ball_pool', label: '8-Ball Pool', isGaming: false },
  { value: 'bowling', label: 'Bowling', isGaming: false },
  { value: 'carrom', label: 'Carrom', isGaming: false },
  { value: 'foosball', label: 'Foosball', isGaming: false },
];
const GAMING_ACTIVITY_VALUES = ACTIVITY_OPTIONS.filter((a) => a.isGaming).map((a) => a.value);
const PREFERRED_TIER_OPTIONS = [
  { value: 'budget', label: 'Budget' },
  { value: 'mid_range', label: 'Mid-Range' },
  { value: 'high_end', label: 'High-End' },
  { value: 'ultra', label: 'Ultra' },
];
const hasGamingActivity = (activities: string[]) =>
  activities.some((a) => GAMING_ACTIVITY_VALUES.includes(a));

export default function ProfilePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, setUser, logout, switchActiveRole } = useAuthStore();
  const [isSwitchingToOwner, setIsSwitchingToOwner] = useState(false);
  const [switchToOwnerError, setSwitchToOwnerError] = useState('');
  const { showNew: challengeNew } = useChallengeNudge();

  // Entering the owner workspace is a role SWITCH, not a plain navigation. A
  // bare <Link href="/owner/dashboard"> leaves activeRole stuck on 'gamer'
  // while the owner shell renders (the owner layout's AuthGuard allows
  // 'gamer' through, for the onboarding funnel). That desync is what breaks
  // the way back: RoleSwitcher inside the owner portal reads activeRole to
  // decide what it's showing/cycling to, so it still thinks the user is in
  // Gamer Mode and offers to switch TO Owner (a no-op) instead of back to it.
  // Same root cause as the admin entry point bug fixed in RoleSwitcher — see
  // handleEnterAdmin there. Route through switchActiveRole so the backend
  // issues a token with activeRole='cafe_owner' before we navigate.
  const handleGoToOwnerPortal = async () => {
    setSwitchToOwnerError('');
    setIsSwitchingToOwner(true);
    try {
      await switchActiveRole('cafe_owner');
      router.push('/owner/dashboard');
    } catch (err: any) {
      setSwitchToOwnerError(err?.message || 'Failed to open Owner Portal');
    } finally {
      setIsSwitchingToOwner(false);
    }
  };
  const { selectedCity } = useLocationStore();
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [ogOpen, setOgOpen] = useState(false);
  const [isLogoutOpen, setIsLogoutOpen] = useState(false);

  const defaultName = user?.fullName || (user?.email ? user.email.split('@')[0] : 'Khel-O Gamer');
  const defaultPhone = user?.phoneNumber ? user.phoneNumber.replace(/^\+91\s?/, '') : '';

  const [fullName, setFullName] = useState(defaultName);
  const [phoneNumber, setPhoneNumber] = useState(defaultPhone);
  const [phoneError, setPhoneError] = useState('');
  const [nameError, setNameError] = useState('');

  // Seeded from the user's actual persisted `city` first -- the explore
  // page's location-store city is a separate, unrelated concept (just a
  // browse filter) and was previously used here by mistake, which is why
  // editing this field never actually saved: it edited a value that had
  // nothing to do with the account and was never sent to the backend.
  const [homeCity, setHomeCity] = useState(
    canonicalCity(user?.city) || user?.city || (selectedCity && selectedCity !== 'All Cities' ? selectedCity : '')
  );
  const [activities, setActivities] = useState<string[]>(user?.preferences?.activities || []);
  const [favGames, setFavGames] = useState<string[]>(user?.preferences?.favoriteGames || []);
  const [preferredTier, setPreferredTier] = useState<string | null>(
    user?.preferences?.preferredTier ?? null
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const closePasswordModal = () => {
    setIsPasswordModalOpen(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setPasswordError('');
    setPasswordSuccess(false);
  };

  const handleChangePassword = async () => {
    setPasswordError('');
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    setIsChangingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      setPasswordSuccess(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err: any) {
      setPasswordError(err?.message || 'Failed to change password. Please try again.');
    } finally {
      setIsChangingPassword(false);
    }
  };

  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [emailSuccess, setEmailSuccess] = useState(false);
  const [isChangingEmail, setIsChangingEmail] = useState(false);

  const openEmailModal = () => {
    setNewEmail(user?.email ?? '');
    setEmailPassword('');
    setEmailError('');
    setEmailSuccess(false);
    setIsEmailModalOpen(true);
  };

  const closeEmailModal = () => {
    setIsEmailModalOpen(false);
    setNewEmail('');
    setEmailPassword('');
    setEmailError('');
    setEmailSuccess(false);
  };

  const handleChangeEmail = async () => {
    setEmailError('');
    setIsChangingEmail(true);
    try {
      const res = await updateMe({ email: newEmail, currentPassword: emailPassword });
      setUser(res.user);
      setEmailSuccess(true);
      setEmailPassword('');
    } catch (err: any) {
      setEmailError(err?.message || 'Failed to change email. Please try again.');
    } finally {
      setIsChangingEmail(false);
    }
  };

  // The header badge used to just say "Level 4" unconditionally — same rewards
  // data that already powers the real level/XP on the Achievements page, not a
  // second/fake source of truth.
  const { data: rewardsData } = useQuery<{ level: number; achievements?: { id: string; isUnlocked: boolean; emblem?: string; grantedAt?: string | null; campaignCode?: string | null; memberNumber?: number | null }[] }>({
    queryKey: ['rewards'],
    queryFn: async () => {
      const response = await apiClient.get('/api/v1/rewards');
      return response.data.data;
    },
    staleTime: 30_000,
  });

  if (!user) return null;

  const handlePhoneChange = (val: string) => {
    // Only allow numeric digits for Indian mobile numbers
    const digitsOnly = val.replace(/\D/g, '').slice(0, 10);
    setPhoneNumber(digitsOnly);
    if (digitsOnly.length > 0 && digitsOnly.length < 10) {
      setPhoneError('Mobile number must be exactly 10 digits.');
    } else if (digitsOnly.length === 10 && !/^[6-9]\d{9}$/.test(digitsOnly)) {
      setPhoneError('Enter a valid 10-digit Indian mobile number starting with 6-9.');
    } else {
      setPhoneError('');
    }
  };

  const handleNameChange = (val: string) => {
    setFullName(val);
    if (val.trim().length < 2) {
      setNameError('Name must be at least 2 characters.');
    } else {
      setNameError('');
    }
  };

  const toggleGame = (game: string) => {
    if (favGames.includes(game)) {
      setFavGames(favGames.filter((g) => g !== game));
    } else {
      setFavGames([...favGames, game]);
    }
  };

  const toggleActivity = (activity: string) => {
    setActivities((prev) => {
      const next = prev.includes(activity)
        ? prev.filter((a) => a !== activity)
        : [...prev, activity];
      // Clearing the last gaming activity also clears the fields that only
      // make sense alongside one, so a stale tier/games list can't be saved.
      if (!hasGamingActivity(next)) {
        setPreferredTier(null);
        setFavGames([]);
      }
      return next;
    });
  };

  const handleSaveProfile = async () => {
    if (phoneError || nameError || phoneNumber.length !== 10) return;
    setSaveError('');
    setIsSaving(true);
    try {
      const res = await updateMe({
        fullName,
        phoneNumber: `+91 ${phoneNumber}`,
        ...(homeCity ? { city: homeCity } : {}),
        preferences: {
          activities,
          preferredTier,
          favoriteGames: favGames,
        },
      });
      setUser(res.user);
      // The gamer's name is also displayed wherever their past reviews are
      // cached (React Query's ['cafe-reviews', cafeId]), which setUser above
      // doesn't touch — without this, a name change wouldn't show up on
      // reviews already fetched into the cache until it naturally expired.
      queryClient.invalidateQueries({ queryKey: ['cafe-reviews'] });
      setIsEditOpen(false);
    } catch (err: any) {
      setSaveError(err?.message || 'Failed to save profile. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 max-w-5xl mx-auto pb-24">
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
      <div className="flex min-w-0 flex-col gap-4">
      {/* Signed in with no phone number: ask here, in context (the Me tab carries a red dot until it is saved). */}
      <PhoneCaptureCard where="profile" />
      {/* Profile Header Card */}
      <Card elevation="raised" className="overflow-hidden border border-primary/20">
        <CardContent className="p-4 sm:p-5 flex flex-row items-center gap-4">
          <Avatar name={fullName} src={user.avatarUrl} size="lg" className="flex-shrink-0" />

          <div className="flex flex-1 flex-col gap-0.5 min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-heading text-h3 font-bold text-text-primary truncate">{fullName}</h1>
              <Badge variant="primary" size="sm" className="flex-shrink-0">
                Level {rewardsData?.level ?? 1}
              </Badge>
            </div>
            <p className="text-caption text-text-secondary truncate">{user.email}</p>
            {(() => {
              const list = rewardsData?.achievements ?? [];
              const emblems = list.filter((a) => isHelperBadgeKey(a.emblem) && a.isUnlocked);
              const og = list.find((a) => a.id === 'special_access' && a.isUnlocked);
              if (emblems.length === 0 && !og) return null;
              // One tidy row: small emblems, then the OG pill; wraps only on very narrow screens.
              return (
                <>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                    {emblems.length > 0 && (
                      <Link href="/achievements" className="flex items-center gap-1" aria-label="Your helper badges. See your achievements">
                        {emblems.map((a) => (
                          <HelperEmblem key={a.id} badge={a.emblem as 'day_one' | 'matchmaker' | 'local_legend'} size={28} />
                        ))}
                      </Link>
                    )}
                    {og && (
                      <button
                        type="button"
                        onClick={() => setOgOpen(true)}
                        className="inline-flex w-fit rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                        aria-label={`${OG_BADGE_NAME} OG badge. Tap for details`}
                        aria-haspopup="dialog"
                      >
                        <SpecialAccessBadge size="sm" tappable />
                      </button>
                    )}
                  </div>
                  {og && (
                    <OgBadgeSheet
                      isOpen={ogOpen}
                      onClose={() => setOgOpen(false)}
                      firstName={fullName.trim().split(/\s+/)[0]}
                      grantedAt={og.grantedAt}
                      campaignCode={og.campaignCode}
                      memberNumber={og.memberNumber}
                    />
                  )}
                </>
              );
            })()}

            <div className="flex items-center gap-2 text-caption text-text-secondary mt-1 flex-wrap">
              <span className="flex items-center gap-1 font-data">
                <Phone className="h-3 w-3 text-primary flex-shrink-0" />
                <span>+91 {phoneNumber}</span>
              </span>
              <span className="flex items-center gap-1">
                <MapPin className="h-3 w-3 text-accent flex-shrink-0" />
                <span>{homeCity || 'Add your city'}</span>
              </span>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsEditOpen(true)}
            className="gap-1 text-caption flex-shrink-0"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Edit</span>
          </Button>
        </CardContent>
      </Card>

      {/* Pending Staff Invitation Banner */}
      {user.pendingInvitations && user.pendingInvitations.length > 0 && (
        <div className="flex flex-col gap-2">
          {user.pendingInvitations.map((inv) => (
            <Card key={inv.id} elevation="raised" className="border-2 border-emerald-500/50 bg-gradient-to-r from-emerald-500/10 via-card to-amber-500/10">
              <CardContent className="p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 font-bold flex-shrink-0">
                    <Users className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-heading text-body font-bold text-text-primary flex items-center gap-2">
                      <span>🎉 Staff Invitation: {inv.venueName}</span>
                    </h3>
                    <p className="text-caption text-text-secondary">
                      You have been invited to join {inv.venueName} as venue staff.
                    </p>
                  </div>
                </div>

                <Link href={`/accept-invitation?token=${inv.token}`} className="w-full sm:w-auto flex-shrink-0">
                  <Button variant="primary" size="sm" className="w-full bg-emerald-500 hover:bg-emerald-400 [--edge:#047857] text-slate-950 font-bold gap-1.5 shadow-card">
                    <span>Accept Invitation</span>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Squad: the invite link and how many friends it brought in. */}
      {user.role === 'gamer' && <InviteCard where="profile" />}

      {/* Gamer Preferences Breakdown */}
      <Card elevation="resting">
        <CardContent className="p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="font-heading text-h4 text-text-primary flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-accent" />
              <span>Activity & Hardware Preferences</span>
            </h3>
            <button
              onClick={() => setIsEditOpen(true)}
              className="text-caption font-bold text-primary hover:underline"
            >
              Manage
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-caption">
            <div className="p-3 rounded-2xl bg-surface flex flex-col gap-1">
              <span className="text-overline text-text-secondary flex items-center gap-1">
                <Gamepad2 className="h-3 w-3 text-primary" /> Preferred Activities
              </span>
              <div className="flex items-center gap-1 flex-wrap mt-0.5">
                {activities.length === 0 && (
                  <span className="text-text-secondary">Not set</span>
                )}
                {activities.map((a) => {
                  const opt = ACTIVITY_OPTIONS.find((o) => o.value === a);
                  return (
                    <span key={a} className="rounded-full bg-card px-2.5 py-0.5 font-semibold text-text-primary border border-border">
                      {opt?.label ?? a}
                    </span>
                  );
                })}
              </div>
            </div>

            {hasGamingActivity(activities) && (
              <div className="p-3 rounded-2xl bg-surface flex flex-col gap-1">
                <span className="text-overline text-text-secondary flex items-center gap-1">
                  <Cpu className="h-3 w-3 text-accent" /> Preferred Hardware Tier
                </span>
                <span className="font-semibold text-primary mt-0.5">
                  {PREFERRED_TIER_OPTIONS.find((t) => t.value === preferredTier)?.label ?? 'Not set'}
                </span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Partner Conversion / Application Status Banner */}
      {user.roles && user.roles.includes('cafe_owner') ? (
        <Card elevation="resting" className="border border-emerald-500/30 bg-gradient-to-r from-emerald-500/10 via-card to-amber-500/10">
          <CardContent className="p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 shadow-card flex-shrink-0 font-bold">
                <Store className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-heading text-body font-bold text-text-primary">Café Owner Portal Access</h3>
                <p className="text-caption text-text-secondary">
                  Manage your gaming venue, live bookings & payouts.
                </p>
              </div>
            </div>

            <div className="flex-shrink-0 w-full sm:w-auto flex flex-col items-end gap-1">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleGoToOwnerPortal}
                disabled={isSwitchingToOwner}
                className="gap-1.5 w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold disabled:opacity-60"
              >
                <span>{isSwitchingToOwner ? 'Switching…' : 'Go to Owner Portal'}</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
              {switchToOwnerError && (
                <span className="text-caption text-rose-500 font-medium">{switchToOwnerError}</span>
              )}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card elevation="resting" className="border border-primary/20 bg-gradient-to-r from-primary/10 via-card to-accent/10">
          <CardContent className="p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-white shadow-card flex-shrink-0">
                <Store className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-heading text-h4 text-text-primary">Own a Gaming Café?</h3>
                <p className="text-caption text-text-secondary">
                  List your venue on KHEL-O to automate station bookings.
                </p>
              </div>
            </div>

            <Link href="/partner" className="flex-shrink-0 w-full sm:w-auto">
              <Button variant="primary" size="sm" className="gap-1.5 w-full">
                <span>Become Partner</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </Link>
          </CardContent>
        </Card>
      )}

      </div>
      <div className="flex min-w-0 flex-col gap-4">
      <TournamentPassCards where="profile" />
      {/* Navigation Quick Links */}
      <Card elevation="resting">
        <CardContent className="p-1 flex flex-col divide-y divide-border/60">
          <Link
            href="/bookings"
            className="flex items-center justify-between p-3.5 hover:bg-surface rounded-xl transition-colors"
          >
            <div className="flex items-center gap-3 text-text-primary font-semibold text-body">
              <Ticket className="h-4 w-4 text-primary" />
              <span>My Booking Passes</span>
            </div>
            <ChevronRight className="h-4 w-4 text-text-secondary" />
          </Link>

          <Link
            href="/my-challenges"
            className={`flex items-center justify-between p-3.5 rounded-xl transition-colors ${
              challengeNew ? 'bg-primary/10 ring-2 ring-primary/40 hover:bg-primary/15' : 'hover:bg-surface'
            }`}
          >
            <div className="flex items-center gap-3 text-text-primary font-semibold text-body">
              <Swords className="h-4 w-4 text-primary" />
              <span>My challenges</span>
              {challengeNew && (
                <span className="rounded-full bg-accent px-2 py-px text-[10px] font-bold uppercase tracking-wide text-white">New</span>
              )}
            </div>
            <span className="flex items-center gap-1.5">
              {challengeNew && <span className="text-caption font-semibold text-primary">Challenge open</span>}
              <ChevronRight className="h-4 w-4 text-text-secondary" />
            </span>
          </Link>

          <Link
            href="/achievements"
            className="flex items-center justify-between p-3.5 hover:bg-surface rounded-xl transition-colors"
          >
            <div className="flex items-center gap-3 text-text-primary font-semibold text-body">
              <Sparkles className="h-4 w-4 text-accent" />
              <span>Achievements & Badges</span>
            </div>
            <ChevronRight className="h-4 w-4 text-text-secondary" />
          </Link>

          <Link
            href="/support"
            className="flex items-center justify-between p-3.5 hover:bg-surface rounded-xl transition-colors"
          >
            <div className="flex items-center gap-3 text-text-primary font-semibold text-body">
              <LifeBuoy className="h-4 w-4 text-text-secondary" />
              <span>Help & Support</span>
            </div>
            <ChevronRight className="h-4 w-4 text-text-secondary" />
          </Link>

          <Link
            href="/about"
            className="flex items-center justify-between p-3.5 hover:bg-surface rounded-xl transition-colors"
          >
            <div className="flex items-center gap-3 text-text-primary font-semibold text-body">
              <Info className="h-4 w-4 text-text-secondary" />
              <span>About KHEL-O</span>
            </div>
            <ChevronRight className="h-4 w-4 text-text-secondary" />
          </Link>

          <Link
            href="/contact"
            className="flex items-center justify-between p-3.5 hover:bg-surface rounded-xl transition-colors"
          >
            <div className="flex items-center gap-3 text-text-primary font-semibold text-body">
              <Phone className="h-4 w-4 text-text-secondary" />
              <span>Contact Us</span>
            </div>
            <ChevronRight className="h-4 w-4 text-text-secondary" />
          </Link>

          <button
            onClick={openEmailModal}
            className="flex items-center justify-between p-3.5 hover:bg-surface rounded-xl transition-colors text-left"
          >
            <div className="flex items-center gap-3 text-text-primary font-semibold text-body">
              <Mail className="h-4 w-4 text-text-secondary" />
              <span>Change Email</span>
            </div>
            <ChevronRight className="h-4 w-4 text-text-secondary" />
          </button>

          {user.hasPassword === false ? (
            <div className="flex items-center justify-between p-3.5 rounded-xl opacity-60">
              <div className="flex items-center gap-3 text-text-secondary font-semibold text-body">
                <KeyRound className="h-4 w-4" />
                <span>Password — Managed by Google Sign-In</span>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setIsPasswordModalOpen(true)}
              className="flex items-center justify-between p-3.5 hover:bg-surface rounded-xl transition-colors text-left"
            >
              <div className="flex items-center gap-3 text-text-primary font-semibold text-body">
                <KeyRound className="h-4 w-4 text-text-secondary" />
                <span>Change Password</span>
              </div>
              <ChevronRight className="h-4 w-4 text-text-secondary" />
            </button>
          )}

          <PersonalisedSwitch />

          {/* Google Play requires deletion to be reachable inside the app. */}
          <Link
            href="/delete-account"
            className="flex items-center justify-between p-3.5 hover:bg-surface rounded-xl transition-colors"
          >
            <div className="flex items-center gap-3 text-error font-semibold text-body">
              <Trash2 className="h-4 w-4" />
              <span>Delete Account</span>
            </div>
            <ChevronRight className="h-4 w-4 text-text-secondary" />
          </Link>
        </CardContent>
      </Card>

      {/* Install to home screen + notifications switch */}
      <Card elevation="raised">
        <CardContent className="p-0">
          <AppInstallAndAlerts />
        </CardContent>
      </Card>

      {/* Legal links: one quiet line each, so nothing wraps into a ragged block. */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 px-1 text-caption text-text-secondary">
        <Link href="/terms" className="flex min-h-[40px] items-center hover:text-primary transition-colors">Terms &amp; Conditions</Link>
        <Link href="/privacy" className="flex min-h-[40px] items-center hover:text-primary transition-colors">Privacy Policy</Link>
        <Link href="/refund-policy" className="flex min-h-[40px] items-center hover:text-primary transition-colors">Cancellations &amp; Refunds</Link>
        <Link href="/shipping-policy" className="flex min-h-[40px] items-center hover:text-primary transition-colors">Service Delivery</Link>
      </div>

      {/* Sign Out Button */}
      <Button
        variant="destructive"
        size="md"
        onClick={() => setIsLogoutOpen(true)}
        className="gap-2 mt-1"
      >
        <LogOut className="h-4 w-4" />
        <span>Sign Out</span>
      </Button>
      </div>
      </div>

      {/* Edit Profile Modal */}
      <Modal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title="Edit Gamer Profile"
        description="Update your personal information and gaming preferences."
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={() => setIsEditOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleSaveProfile}
              disabled={Boolean(phoneError || nameError)}
              isLoading={isSaving}
              loadingText="Saving…"
            >
              Save Profile
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          {saveError && (
            <div className="rounded-xl bg-error/10 border border-error/20 p-3 text-caption text-error">
              {saveError}
            </div>
          )}
          <div>
            <label className="text-caption font-semibold text-text-secondary mb-1 block">Full Name</label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => handleNameChange(e.target.value)}
              className="w-full rounded-xl border border-border bg-surface px-3.5 py-2 text-body text-text-primary focus:ring-2 focus:ring-primary/40 focus:outline-none"
            />
            {nameError && <p className="text-caption text-error mt-1">{nameError}</p>}
          </div>

          <div>
            <label className="text-caption font-semibold text-text-secondary mb-1 block">10-Digit Mobile Number (India)</label>
            <div className="relative flex items-center">
              <span className="absolute left-3.5 text-caption font-bold text-text-secondary">+91</span>
              <input
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                value={phoneNumber}
                maxLength={10}
                onChange={(e) => handlePhoneChange(e.target.value)}
                placeholder="9876543210"
                className="w-full rounded-xl border border-border bg-surface pl-12 pr-3.5 py-2 font-data text-body text-text-primary focus:ring-2 focus:ring-primary/40 focus:outline-none"
              />
            </div>
            {phoneError && <p className="text-caption text-error mt-1">{phoneError}</p>}
          </div>

          <div>
            <label className="text-caption font-semibold text-text-secondary mb-1 block">Home City</label>
            <select
              value={homeCity}
              onChange={(e) => setHomeCity(e.target.value)}
              className="w-full rounded-xl border border-border bg-surface px-3.5 py-2 text-body text-text-primary focus:ring-2 focus:ring-primary/40 focus:outline-none"
            >
              {!homeCity && <option value="" disabled>Choose your city</option>}
              {(homeCity && !CITIES.includes(homeCity) ? [homeCity, ...CITIES] : CITIES).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-caption font-semibold text-text-secondary mb-1.5 block">Preferred Activities</label>
            <div className="flex items-center gap-1.5 flex-wrap">
              {ACTIVITY_OPTIONS.map((opt) => {
                const isSelected = activities.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleActivity(opt.value)}
                    className={`rounded-full px-3 py-1 text-caption font-semibold transition-all ${
                      isSelected
                        ? 'bg-primary text-white shadow-sm'
                        : 'bg-surface text-text-secondary border border-border hover:bg-border/40'
                    }`}
                  >
                    {opt.label} {isSelected ? '✓' : ''}
                  </button>
                );
              })}
            </div>
          </div>

          {hasGamingActivity(activities) && (
            <>
              <div>
                <label className="text-caption font-semibold text-text-secondary mb-1 block">Preferred Hardware Tier</label>
                <select
                  value={preferredTier ?? ''}
                  onChange={(e) => setPreferredTier(e.target.value || null)}
                  className="w-full rounded-xl border border-border bg-surface px-3.5 py-2 text-body text-text-primary focus:ring-2 focus:ring-primary/40 focus:outline-none"
                >
                  <option value="">Not set</option>
                  {PREFERRED_TIER_OPTIONS.map((tier) => (
                    <option key={tier.value} value={tier.value}>
                      {tier.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-caption font-semibold text-text-secondary mb-1.5 block">Favorite Games</label>
                <p className="text-caption text-text-secondary mb-1">
                  Type a game and press Enter to add it.
                </p>
                <div className="flex items-center gap-1.5 flex-wrap mb-2">
                  {favGames.map((game) => (
                    <span
                      key={game}
                      className="flex items-center gap-1 rounded-full bg-secondary text-white px-3 py-1 text-caption font-semibold"
                    >
                      {game}
                      <button type="button" onClick={() => toggleGame(game)} className="ml-1">
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <input
                  type="text"
                  placeholder="e.g. Valorant"
                  onKeyDown={(e) => {
                    const val = (e.target as HTMLInputElement).value.trim();
                    if (e.key === 'Enter' && val) {
                      e.preventDefault();
                      if (!favGames.includes(val)) setFavGames([...favGames, val]);
                      (e.target as HTMLInputElement).value = '';
                    }
                  }}
                  className="w-full rounded-xl border border-border bg-surface px-3.5 py-2 text-body text-text-primary focus:ring-2 focus:ring-primary/40 focus:outline-none"
                />
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* Logout Confirmation Dialog */}
      <Modal
        isOpen={isLogoutOpen}
        onClose={() => setIsLogoutOpen(false)}
        title="Sign Out"
        description="Are you sure you want to sign out of your KHEL-O account?"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={() => setIsLogoutOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={logout}>
              Confirm Sign Out
            </Button>
          </div>
        }
      >
        <p className="text-caption text-text-secondary">
          You will need to sign back in to access your digital gaming passes and active sessions.
        </p>
      </Modal>

      {/* Change Password Modal */}
      <Modal
        isOpen={isPasswordModalOpen}
        onClose={closePasswordModal}
        title="Change Password"
        description="Use a password you don't use anywhere else."
        footer={
          passwordSuccess ? (
            <Button variant="primary" onClick={closePasswordModal} className="w-full">
              Done
            </Button>
          ) : (
            <div className="flex items-center justify-end gap-2">
              <Button variant="ghost" onClick={closePasswordModal}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={handleChangePassword}
                disabled={!currentPassword || !newPassword || !confirmNewPassword}
                isLoading={isChangingPassword}
                loadingText="Changing…"
              >
                Change Password
              </Button>
            </div>
          )
        }
      >
        {passwordSuccess ? (
          <div className="flex flex-col items-center gap-2 py-4 text-center">
            <CheckCircle2 className="h-9 w-9 text-success" />
            <p className="text-body font-semibold text-text-primary">Password changed</p>
            <p className="text-caption text-text-secondary">
              Your password has been updated. Use it next time you sign in.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {passwordError && (
              <div className="rounded-xl bg-error/10 border border-error/20 p-3 text-caption text-error">
                {passwordError}
              </div>
            )}

            <Input
              label="Current Password"
              type="password"
              placeholder="••••••••"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              leftIcon={<Lock className="h-4 w-4" />}
              autoComplete="current-password"
            />

            <Input
              label="New Password"
              type="password"
              placeholder="At least 8 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              leftIcon={<KeyRound className="h-4 w-4" />}
              hint="Must be at least 8 characters"
              autoComplete="new-password"
            />

            <Input
              label="Confirm New Password"
              type="password"
              placeholder="Re-enter new password"
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              leftIcon={<KeyRound className="h-4 w-4" />}
              autoComplete="new-password"
            />
          </div>
        )}
      </Modal>

      {/* Change Email Modal */}
      <Modal
        isOpen={isEmailModalOpen}
        onClose={closeEmailModal}
        title="Change Email"
        description="Your password confirms it's really you — no verification email is sent."
        footer={
          emailSuccess ? (
            <Button variant="primary" onClick={closeEmailModal} className="w-full">
              Done
            </Button>
          ) : (
            <div className="flex items-center justify-end gap-2">
              <Button variant="ghost" onClick={closeEmailModal}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={handleChangeEmail}
                disabled={!newEmail || !emailPassword}
                isLoading={isChangingEmail}
                loadingText="Changing…"
              >
                Change Email
              </Button>
            </div>
          )
        }
      >
        {emailSuccess ? (
          <div className="flex flex-col items-center gap-2 py-4 text-center">
            <CheckCircle2 className="h-9 w-9 text-success" />
            <p className="text-body font-semibold text-text-primary">Email changed</p>
            <p className="text-caption text-text-secondary">
              Use {newEmail} next time you sign in.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {emailError && (
              <div className="rounded-xl bg-error/10 border border-error/20 p-3 text-caption text-error">
                {emailError}
              </div>
            )}

            <Input
              label="New Email"
              type="email"
              placeholder="you@example.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              leftIcon={<Mail className="h-4 w-4" />}
              autoComplete="email"
            />

            <Input
              label="Current Password"
              type="password"
              placeholder="••••••••"
              value={emailPassword}
              onChange={(e) => setEmailPassword(e.target.value)}
              leftIcon={<Lock className="h-4 w-4" />}
              autoComplete="current-password"
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
