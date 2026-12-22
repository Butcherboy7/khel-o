'use client';

import { useState, useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  Store,
  Clock,
  CheckCircle2,
  AlertCircle,
  ChevronRight,
  ChevronLeft,
  ShieldCheck,
  MapPin,
  CreditCard,
  Monitor,
  Gamepad2,
  FileText,
  Pencil
} from 'lucide-react';
import { getOnboardingDraft, saveOnboardingDraft, submitOnboardingApplication } from '@/lib/api/owner';
import { ONBOARDING_STEP_TITLES } from '@/lib/onboardingSteps';
import { PaymentQrField } from '@/components/owner/PaymentQrField';
import { uploadCafePhoto, uploadMenuPhoto, deleteCafePhoto, deleteMenuPhoto } from '@/lib/api/settings';
import { useAuthStore } from '@/store/authStore';
import { Button, Input, NumericField, Textarea, Card, CardContent, Badge } from '@/components/ui';
import { GOOGLE_MAPS_URL_PATTERN } from '@/lib/googleMapsUrl';
import { LocationSearchInput, type SelectedLocation } from '@/components/ui/LocationSearchInput';
import { PlatformTierConfigurator } from '@/components/owner/PlatformTierConfigurator';
import { INDIAN_STATES } from '@/constants/states';
import { PLATFORMS, PLATFORM_MODELS } from '@/constants/platforms';
import type { Platform } from '@/constants/platforms';
import { PRESET_GAMES_BY_PLATFORM } from '@/constants/games';
import type { TierConfig } from '@/types/tier';
import { safeRandomUUID } from '@/lib/uuid';
import { getPublicEnv } from '@/lib/runtimeEnv';
import { Open24Toggle } from '@/components/owner/Open24Toggle';

interface OnboardingState {
  name: string;
  description: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pincode: string;
  locationId: number | null;
  latitude: number | null;
  longitude: number | null;
  googleMapsUrl: string;
  phoneNumber: string;
  email: string;
  businessPan: string;
  hasGst: boolean;
  gstin: string;
  legalDocumentUrl: string;
  upiVpa: string;
  confirmUpiVpa: string;
  paymentQrUrl: string;
  bankAccountNumber: string;
  confirmBankAccountNumber: string;
  bankAccountNumberMasked: string;
  bankIfsc: string;
  accountHolderName: string;
  bankName: string;
  accountType: 'savings' | 'current' | '';
  openingTime: string;
  closingTime: string;
  hardwareTiers: TierConfig[];
  supportedGames: Record<string, string[]>;
  amenities: string[];
  photos: string[];
  menuPhotos: string[];
  cancellationPolicy: string;
  houseRules: string[];
  instagram: string;
  discord: string;
  cafeId: string | null;
}

const INITIAL_STATE: OnboardingState = {
  name: '',
  description: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  pincode: '',
  locationId: null,
  latitude: null,
  longitude: null,
  googleMapsUrl: '',
  phoneNumber: '',
  email: '',
  businessPan: '',
  hasGst: false,
  gstin: '',
  legalDocumentUrl: '',
  upiVpa: '',
  confirmUpiVpa: '',
  paymentQrUrl: '',
  bankAccountNumber: '',
  confirmBankAccountNumber: '',
  bankAccountNumberMasked: '',
  bankIfsc: '',
  accountHolderName: '',
  bankName: '',
  accountType: '',
  openingTime: '09:00',
  closingTime: '23:00',
  hardwareTiers: [],
  supportedGames: {},
  amenities: ['High-speed Wi-Fi', 'Air Conditioned', 'Snacks & Drinks'],
  photos: [],
  menuPhotos: [],
  cancellationPolicy: 'Free cancellation up to 2 hours before session start time.',
  houseRules: ['No outside food or drinks at the gaming seats.', 'Valid Photo ID required at check-in.'],
  instagram: '',
  discord: '',
  cafeId: null,
};

function ReviewSection({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 bg-surface p-5 rounded-2xl border border-border text-body">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <h3 className="font-heading text-h3 text-text-primary">{title}</h3>
        <button
          type="button"
          onClick={onEdit}
          className="flex items-center gap-1 text-caption font-semibold text-primary hover:underline"
        >
          <Pencil className="w-3.5 h-3.5" />
          Edit
        </button>
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-text-secondary">{label}:</span>
      <span className="font-semibold text-text-primary text-right break-words">{value}</span>
    </div>
  );
}

export default function OnboardingWizardPage() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  // One door: owners apply through the short details form now.
  useEffect(() => { router.replace('/list-your-cafe'); }, [router]);

  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState<OnboardingState>(INITIAL_STATE);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step1Errors, setStep1Errors] = useState<Record<string, string>>({});
  const [step2Errors, setStep2Errors] = useState<Record<string, string>>({});
  const [step3Errors, setStep3Errors] = useState<Record<string, string>>({});
  // First-invalid-field focus target for Step 1: a plain ref map (not
  // per-field useRef calls) since the set of fields is static and known
  // up front, so one map covers all of them without extra hooks.
  const step1FieldRefs = useRef<Record<string, HTMLInputElement | HTMLSelectElement | null>>({});
  const isSubmittingRef = useRef(false);
  const [showBankFallback, setShowBankFallback] = useState(false);
  const [customGameInput, setCustomGameInput] = useState<Record<string, string>>({});
  const [agreedToOwnerTerms, setAgreedToOwnerTerms] = useState(false);

  // Load server-persisted draft on mount with StrictMode cleanup flag
  useEffect(() => {
    let isMounted = true;
    async function loadDraft() {
      try {
        const res = await getOnboardingDraft();
        if (isMounted && res.cafeId) {
          setFormData((prev) => ({ ...prev, cafeId: res.cafeId }));
        }
        if (isMounted && res.draft && Object.keys(res.draft).length > 0) {
          const draft: Record<string, any> = { ...res.draft };
          // Sanitize pre-Platform-V2 drafts: the old hardwareTiers shape
          // ({name, gpu, cpu, monitor, ...}, no `platform`) renders nothing
          // in PlatformTierConfigurator but is still silently carried in
          // formData and submitted as an invisible "ghost" tier with
          // fabricated specs (see final-review.md C3). Drop any entry that
          // isn't a real platform-shaped config, and mint an id for any
          // survivor that's missing one.
          if (Array.isArray(draft.hardwareTiers)) {
            draft.hardwareTiers = draft.hardwareTiers
              .filter((t: any) => t && typeof t.platform === 'string' && t.platform.length > 0)
              .map((t: any) => (t.id ? t : { ...t, id: safeRandomUUID() }));
          }
          // Sanitize pre-Platform-V2 drafts: supportedGames used to be a flat
          // string[] (PC-only). Merging that raw array into formData now —
          // where it's typed Record<string, string[]> — would make
          // Object.values() iterate array elements instead of game lists and
          // send an array to a backend that now expects a per-platform dict.
          // Mirror backend migration 031's fixup and wrap it under "pc".
          if (Array.isArray(draft.supportedGames)) {
            draft.supportedGames = { pc: draft.supportedGames };
          }
          setFormData((prev) => ({ ...prev, ...draft }));
          if (res.draft.step && typeof res.draft.step === 'number') {
            setStep(res.draft.step);
          }
        }
      } catch {
        // Fallback to local session
      }
    }
    loadDraft();
    return () => {
      isMounted = false;
    };
  }, []);

  const updateField = (field: keyof OnboardingState, value: any) => {
    // Functional update, not a spread off the render-scoped `formData`
    // closure: two updateField calls fired synchronously in the same
    // handler (e.g. the GST Yes/No buttons below) previously both spread
    // from that same stale snapshot, so the second setFormData clobbered
    // the first field change and the click appeared to do nothing.
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const clearStep1Error = (field: string) => {
    setStep1Errors((prev) => {
      if (!(field in prev)) return prev;
      const { [field]: _removed, ...rest } = prev;
      return rest;
    });
  };

  const clearStep3Error = (field: string) => {
    setStep3Errors((prev) => {
      if (!(field in prev)) return prev;
      const { [field]: _removed, ...rest } = prev;
      return rest;
    });
  };

  const addCustomGame = (platform: string) => {
    const name = customGameInput[platform]?.trim();
    if (!name) return;
    const existing = formData.supportedGames[platform] || [];
    if (existing.includes(name)) {
      setCustomGameInput((prev) => ({ ...prev, [platform]: '' }));
      return;
    }
    updateField('supportedGames', { ...formData.supportedGames, [platform]: [...existing, name] });
    setCustomGameInput((prev) => ({ ...prev, [platform]: '' }));
  };

  const toggleGame = (platform: string, game: string) => {
    const existing = formData.supportedGames[platform] || [];
    const updated = existing.includes(game) ? existing.filter((g) => g !== game) : [...existing, game];
    updateField('supportedGames', { ...formData.supportedGames, [platform]: updated });
  };

  const removeGame = (platform: string, game: string) => {
    const existing = formData.supportedGames[platform] || [];
    updateField('supportedGames', { ...formData.supportedGames, [platform]: existing.filter((g) => g !== game) });
  };

  const handleNext = async () => {
    setError(null);
    
    // Step 1: Basic validation. Same required set as before (name,
    // addressLine1, city, state, pincode) — just reported per-field instead
    // of as one top-level "some field is wrong" banner, since the review
    // specifically flagged the pincode error rendering at the top of the
    // page instead of next to the Pincode input.
    if (step === 1) {
      const errors: Record<string, string> = {};

      if (!formData.name) {
        errors.name = 'Café name is required.';
      } else if (formData.name.trim().length < 2) {
        errors.name = 'Café Name must be at least 2 characters long.';
      }
      if (!formData.addressLine1) {
        errors.addressLine1 = 'Address Line 1 is required.';
      }
      // Optional field, but validated when provided — GOOGLE_MAPS_URL_PATTERN
      // was imported but never actually checked anywhere, so a garbage URL
      // used to sail through Step 1 and only fail at final submit (the
      // backend's validate_google_maps_url 422s on it there).
      if (formData.googleMapsUrl && !GOOGLE_MAPS_URL_PATTERN.test(formData.googleMapsUrl)) {
        errors.googleMapsUrl = 'Please enter a valid Google Maps link (e.g. https://maps.app.goo.gl/...).';
      }
      if (!formData.state) {
        errors.state = 'Please select your state or union territory.';
      }
      if (!formData.city) {
        errors.city = 'Please search and select your city or town.';
      }
      if (!formData.pincode) {
        errors.pincode = 'Pincode is required.';
      } else if (!/^\d{6}$/.test(formData.pincode)) {
        errors.pincode = 'Please enter a valid 6-digit Indian pincode.';
      }

      setStep1Errors(errors);
      if (Object.keys(errors).length > 0) {
        setError('Please fix the fields marked in red before you continue.');
        const fieldOrder = ['name', 'googleMapsUrl', 'addressLine1', 'pincode'];
        const firstInvalidField = fieldOrder.find((f) => errors[f]);
        const el = firstInvalidField ? step1FieldRefs.current[firstInvalidField] : null;
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el?.focus();
        return;
      }
    } else if (Object.keys(step1Errors).length > 0) {
      setStep1Errors({});
    }
    
    // Step 2: Business verification. Required-field policy mirrors the
    // backend's OnboardingSubmitRequest (owner.py): phone_number is the only
    // field declared with `...` (required) there — email, businessPan,
    // legalDocumentUrl stay optional, and gstin is only required when
    // hasGst is set. Enforcing this here (not just formatting it when
    // present) closes the gap where "Next Step" advanced past Step 2 with
    // no phone number, which the final submit silently papered over with a
    // hardcoded placeholder number (see handleSubmit below).
    if (step === 2) {
      const errors: Record<string, string> = {};

      if (!formData.phoneNumber) {
        errors.phoneNumber = 'Business contact phone number is required.';
      } else if (!/^\+91[6-9]\d{9}$/.test(formData.phoneNumber)) {
        errors.phoneNumber = 'Please enter a valid Indian mobile number (+91 XXXXX XXXXX).';
      }

      if (formData.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
        errors.email = 'Please enter a valid email address.';
      }

      if (formData.businessPan) {
        const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
        if (!panRegex.test(formData.businessPan.toUpperCase())) {
          errors.businessPan = 'Please enter a valid 10-character Business PAN format (e.g. ABCDE1234F).';
        }
      }

      if (formData.hasGst && !formData.gstin) {
        errors.gstin = 'GSTIN is required when you have GST registration.';
      } else if (formData.hasGst && formData.gstin) {
        const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
        if (!GSTIN_REGEX.test(formData.gstin.toUpperCase())) {
          errors.gstin = 'Please enter a valid 15-character GSTIN (e.g. 29ABCDE1234F1Z5).';
        }
      }

      setStep2Errors(errors);
      if (Object.keys(errors).length > 0) {
        setError('Please fix the fields marked in red before you continue.');
        return;
      }
    } else if (Object.keys(step2Errors).length > 0) {
      setStep2Errors({});
    }

    // Step 3: Payout Details. UPI is the only required payout method — the
    // bank fallback fields stay genuinely optional (validated only if any
    // of them were filled in), matching both this screen's own copy ("Add
    // bank details (optional...)") and the backend's model_validator
    // (owner.py's bank_fields_given check).
    if (step === 3) {
      const errors: Record<string, string> = {};
      const upiRegex = /^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/;

      if (!formData.upiVpa || !upiRegex.test(formData.upiVpa)) {
        errors.upiVpa = 'Please enter a valid UPI ID (e.g. yourname@okhdfcbank).';
      } else if (formData.upiVpa.trim().toLowerCase() !== formData.confirmUpiVpa.trim().toLowerCase()) {
        errors.confirmUpiVpa = 'UPI ID and confirmation do not match.';
      }

      const bankFieldsGiven = !!(formData.accountHolderName || formData.bankAccountNumber || formData.bankIfsc);
      if (bankFieldsGiven) {
        if (!formData.accountHolderName || formData.accountHolderName.trim().length < 2) {
          errors.accountHolderName = 'Account holder name must be at least 2 characters.';
        }
        if (!/^\d{8,18}$/.test(formData.bankAccountNumber)) {
          errors.bankAccountNumber = 'Bank account number must be 8-18 digits.';
        } else if (formData.bankAccountNumber !== formData.confirmBankAccountNumber) {
          errors.confirmBankAccountNumber = 'Bank account number and confirmation do not match.';
        }
        if (!formData.bankIfsc || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(formData.bankIfsc.toUpperCase())) {
          errors.bankIfsc = 'Please enter a valid Bank IFSC code (e.g. HDFC0000128).';
        }
      }

      setStep3Errors(errors);
      if (Object.keys(errors).length > 0) {
        setError('Please fix the fields marked in red before you continue.');
        return;
      }
    } else if (Object.keys(step3Errors).length > 0) {
      setStep3Errors({});
    }

    // Step 4: Hardware tiers. Zero tiers is allowed — an application with no
    // resources configured yet is published as a public "Booking Soon"
    // listing on admin approval, not a live bookable café, so there's no
    // "unbookable" risk any more (see admin.py verify_cafe). This lets an
    // owner (or KHEL-O outreach filling in whatever info is available)
    // submit without knowing final hardware/pricing yet and complete it
    // later. Any tier that IS added must still have a model, though — mirrors
    // owner/tiers/page.tsx's blank-model guard so both consumers of
    // PlatformTierConfigurator enforce the same guarantee.
    if (step === 4) {
      const hasBlankModel = (formData.hardwareTiers || []).some((t) => !t.model || !t.model.trim());
      if (hasBlankModel) {
        setError('Pick a model for every setup before you continue.');
        return;
      }
    }

    const nextStep = Math.min(step + 1, 6);
    setStep(nextStep);
    try {
      // Payout fields are deliberately excluded from the server-persisted
      // draft: the final submit already stores them properly (encrypted
      // bank account number, masked on every later read — see
      // OwnerPayoutAccount), but this autosave blob is a plain JSON column
      // (Cafe.draft_data) that round-trips verbatim through GET
      // /onboarding/draft on every reload. Back/Next within this session is
      // unaffected — that's plain React state, not this payload.
      const { upiVpa, confirmUpiVpa, bankAccountNumber, confirmBankAccountNumber, bankIfsc, accountHolderName, ...draftSafeFields } = formData;
      const saveRes = await saveOnboardingDraft(nextStep, draftSafeFields);
      if (saveRes?.cafeId) {
        setFormData((prev) => ({ ...prev, cafeId: saveRes.cafeId as string }));
      }
    } catch {
      // The step transition above already happened client-side, so don't
      // block navigation — but a silently-swallowed failure here meant a
      // refresh right after could lose this step's edits with zero warning
      // (the header still showed "Auto-Saving Progress"). Surface it instead
      // so the owner knows to stay on this device/connection until it saves.
      setError("Your progress couldn't be saved — check your connection. Your answers are safe on this screen, but may be lost if you leave or refresh before it saves.");
    }
  };

  const handleBack = () => {
    setError(null);
    setStep((s) => Math.max(s - 1, 1));
  };

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    // The Submit button's own `disabled={isLoading}` only takes effect once
    // React commits the re-render, which lags a synchronous double-tap (two
    // click events dispatched before that commit both reach this handler).
    // Gate on the ref immediately — it's set before any await, so the
    // second call sees it this same tick and bails before hitting the API.
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setError(null);

    if (!agreedToOwnerTerms) {
      isSubmittingRef.current = false;
      setError('Please agree to the café partner terms and the privacy policy to send your application.');
      return;
    }

    setIsSubmitting(true);

    const formatTimeString = (timeStr: string) => {
      if (!timeStr) return '09:00:00';
      if (timeStr.length === 5) return `${timeStr}:00`;
      return timeStr;
    };

    const formattedHardwareTiers = (formData.hardwareTiers || []).map((c: TierConfig) =>
      c.tierType === 'activity'
        ? {
            // Activity tiers (Snooker, Air Hockey, etc.) carry no
            // platform/model — sending platform: 'other' here previously
            // made the backend create them as indistinguishable
            // platform="other" GAMING tiers, since OnboardingHardwareTierItem
            // had no tierType/activityKind field to carry the real shape
            // through at all.
            tierType: 'activity',
            activityKind: c.activityKind,
            taxonomyKey: c.taxonomyKey ?? undefined,
            attributes: c.attributes ?? {},
            individualUnits: c.individualUnits,
            hourlyRate: Number(c.pricePerHour) || 100,
            totalSeats: Number(c.totalSeats) || 4,
            appBookableSeats: Number.isFinite(Number(c.appBookableSeats)) ? Number(c.appBookableSeats) : Number(c.totalSeats) || 4,
          }
        : {
            platform: c.platform,
            model: c.model,
            // Trusts the flag PlatformTierConfigurator already set when the owner
            // picked "Custom" and typed free text, and falls back to detecting it
            // from the data (covers a config loaded/left untouched this session)
            // — either way, never inferred purely from the string on the backend.
            isCustomModel:
              c.isCustomModel ||
              (c.platform !== 'other' && !PLATFORM_MODELS[c.platform]?.includes(c.model)),
            hourlyRate: Number(c.pricePerHour) || 100,
            totalSeats: Number(c.totalSeats) || 4,
            appBookableSeats: Number.isFinite(Number(c.appBookableSeats)) ? Number(c.appBookableSeats) : Number(c.totalSeats) || 4,
            isRoom: Boolean(c.isRoom),
            coopEnabled: Boolean(c.coopEnabled),
            coopMaxPlayers: c.coopEnabled || c.isRoom ? c.coopMaxPlayers : undefined,
            coopExtraPlayerPrice: c.coopEnabled || c.isRoom ? c.coopExtraPlayerPrice : undefined,
            refreshRateHz: c.refreshRateHz ?? undefined,
            fpsOverrides: c.fpsOverrides ?? undefined,
          }
    );

    try {
      await submitOnboardingApplication({
        name: formData.name,
        description: formData.description,
        addressLine1: formData.addressLine1,
        addressLine2: formData.addressLine2,
        city: formData.city,
        state: formData.state,
        pincode: formData.pincode || '560001',
        locationId: formData.locationId,
        latitude: formData.latitude,
        longitude: formData.longitude,
        googleMapsUrl: formData.googleMapsUrl || undefined,
        phoneNumber: formData.phoneNumber,
        email: formData.email || user?.email,
        openingTime: formatTimeString(formData.openingTime),
        closingTime: formatTimeString(formData.closingTime),
        totalSeats: formattedHardwareTiers.reduce((sum, t) => sum + t.totalSeats, 0) || 1,
        amenities: formData.amenities,
        photos: formData.photos,
        menuPhotos: formData.menuPhotos,
        supportedGames: formData.supportedGames,
        businessPan: formData.businessPan || undefined,
        gstin: formData.gstin || undefined,
        legalDocumentUrl: formData.legalDocumentUrl || undefined,
        upiVpa: formData.upiVpa,
        confirmUpiVpa: formData.confirmUpiVpa,
        paymentQrUrl: formData.paymentQrUrl || undefined,
        hasGst: formData.hasGst,
        bankName: formData.bankAccountNumber ? (formData.bankName || undefined) : undefined,
        accountType: formData.bankAccountNumber ? (formData.accountType || undefined) : undefined,
        confirmBankAccountNumber: formData.bankAccountNumber ? formData.confirmBankAccountNumber : undefined,
        bankAccountNumber: formData.bankAccountNumber || undefined,
        bankIfsc: formData.bankIfsc || undefined,
        // Gated the same as the other bank fields above: falling back to
        // user?.fullName unconditionally (regardless of whether bank
        // details were entered) made this the only bank field that stayed
        // truthy for a UPI-only owner, which flipped the backend's
        // bank_fields_given check to true and 422'd with "missing: bank
        // account number, bank IFSC" even though bank details are optional.
        accountHolderName: formData.bankAccountNumber ? (formData.accountHolderName || user?.fullName || undefined) : undefined,
        cancellationPolicy: formData.cancellationPolicy,
        houseRules: formData.houseRules,
        socialLinks: { instagram: formData.instagram, discord: formData.discord },
        hardwareTiers: formattedHardwareTiers,
      });

      setIsSubmitted(true);
    } catch (err: any) {
      const details = err?.details || err?.response?.data?.detail;
      let msg = err?.message || 'Couldn’t submit café application. Please try again.';
      if (Array.isArray(details)) {
        const fieldMsgs = details.map((d: any) => `${d.loc?.[d.loc?.length - 1] || 'Field'}: ${d.msg}`).join(', ');
        msg = `Validation Error: ${fieldMsgs}`;
      }
      setError(msg);
    } finally {
      setIsSubmitting(false);
      isSubmittingRef.current = false;
    }
  };

  if (isSubmitted) {
    return (
      <div className="flex flex-col items-center text-center max-w-xl mx-auto py-12 px-4">
        <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-500/10 text-emerald-600 mb-6 shadow-sm">
          <Clock className="h-8 w-8 animate-pulse" />
        </div>

        <Badge variant="success" size="md" className="mb-3">
          Application Submitted Successfully
        </Badge>

        <h1 className="font-heading text-display text-text-primary mb-3">
          Café Application Under Review!
        </h1>

        <p className="text-body text-text-secondary leading-relaxed mb-8">
          Thank you for applying to list <span className="font-semibold text-text-primary">{formData.name}</span> on KHEL. Our platform compliance team will inspect your venue details within 24 hours.
        </p>

        <Card elevation="resting" className="w-full mb-8 text-left bg-surface border border-border">
          <CardContent className="p-5 flex flex-col gap-3">
            <h3 className="font-heading text-h3 text-text-primary">What happens next?</h3>
            <div className="flex items-start gap-3 text-caption text-text-secondary">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 flex-shrink-0 mt-0.5" />
              <span>KHEL-O checks your location, documents and payout details.</span>
            </div>
            <div className="flex items-start gap-3 text-caption text-text-secondary">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 flex-shrink-0 mt-0.5" />
              <span>Once we approve it, your owner portal opens fully.</span>
            </div>
            <div className="flex items-start gap-3 text-caption text-text-secondary">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 flex-shrink-0 mt-0.5" />
              <span>We’ll tell you the moment customers can book your café.</span>
            </div>
          </CardContent>
        </Card>

        <Button
          variant="primary"
          size="lg"
          onClick={async () => {
            try {
              const refreshToken = localStorage.getItem('refreshToken');
              if (refreshToken) {
                const refreshRes = await fetch(`${getPublicEnv('NEXT_PUBLIC_API_URL', 'http://localhost:8000')}/api/v1/auth/refresh`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ refreshToken })
                });
                if (refreshRes.ok) {
                  const data = await refreshRes.json();
                  localStorage.setItem('accessToken', data.data.accessToken);
                  localStorage.setItem('refreshToken', data.data.refreshToken);
                  const userRes = await fetch(`${getPublicEnv('NEXT_PUBLIC_API_URL', 'http://localhost:8000')}/api/v1/auth/refresh`, {
                    headers: { Authorization: `Bearer ${data.data.accessToken}` }
                  });
                  if (userRes.ok) {
                    const userData = await userRes.json();
                    localStorage.setItem('user', JSON.stringify(userData.data?.user || userData.data));
                  }
                }
              }
            } catch {
              // Ignore token sync error
            }
            window.location.href = '/owner/dashboard';
          }}
        >
          Go to Owner Dashboard Status
        </Button>
      </div>
    );
  }

  const stepsList = [
    MapPin, ShieldCheck, CreditCard, Monitor, Gamepad2, FileText,
  ].map((icon, i) => ({ title: ONBOARDING_STEP_TITLES[i], icon }));

  const relevantGamingPlatforms = Array.from(
    new Set(
      formData.hardwareTiers
        .filter((t) => t.tierType !== 'activity' && t.platform)
        .map((t) => t.platform)
    )
  ) as Exclude<Platform, never>[];

  return (
    <div className="max-w-3xl mx-auto pb-16 pt-4 px-4">
      {/* Wizard Header */}
      <div className="flex flex-col gap-3 mb-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500 text-slate-950 shadow-md">
              <Store className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-heading text-h2 text-text-primary">Set up your café</h1>
              <p className="text-caption text-text-secondary">Step {step} of 6: {stepsList[step - 1].title}</p>
            </div>
          </div>
          <Badge variant="success" size="md" className="hidden sm:inline-flex">
            Auto-Saving Progress
          </Badge>
        </div>

        {/* Multi-Step Indicator */}
        <div className="grid grid-cols-6 gap-1.5 mt-2">
          {stepsList.map((s, idx) => {
            const isDone = idx + 1 < step;
            const isCurrent = idx + 1 === step;
            return (
              <div key={idx} className="flex flex-col gap-1">
                <div
                  className={`h-2 rounded-full transition-all duration-300 ${
                    isDone ? 'bg-emerald-500' : isCurrent ? 'bg-primary' : 'bg-border'
                  }`}
                />
                <span className={`text-badge hidden md:block truncate ${isCurrent ? 'text-primary font-bold' : 'text-text-tertiary'}`}>
                  {s.title}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-body text-rose-600 mb-6">
          <AlertCircle className="h-5 w-5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <Card elevation="raised" className="bg-surface border border-border">
        <CardContent className="p-6 md:p-8">
          <form onSubmit={handleSubmit} className="flex flex-col gap-6">
            {/* STEP 1: IDENTITY & MAP PIN */}
            {step === 1 && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="font-heading text-h2 text-text-primary flex items-center gap-2">
                    <MapPin className="h-5 w-5 text-emerald-500" />
                    <span>1. Your café and where it is</span>
                  </h2>
                  <p className="text-caption text-text-secondary">Provide basic business details and drop your pin on Google Maps.</p>
                </div>

                <Input
                  ref={(el) => { step1FieldRefs.current.name = el; }}
                  label="Café name *"
                  placeholder="e.g. Velocity Esports Lounge"
                  value={formData.name}
                  onChange={(e) => {
                    updateField('name', e.target.value);
                    clearStep1Error('name');
                  }}
                  error={step1Errors.name}
                  required
                />

                <Textarea
                  label="About your café (optional)"
                  placeholder="Describe your PC specs, gaming vibe, food options, or tournament setups..."
                  value={formData.description}
                  onChange={(e) => updateField('description', e.target.value)}
                />

                <div className="flex flex-col gap-1.5">
                  <label className="text-caption font-semibold text-text-primary flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 text-emerald-500" />
                    <span>Google Maps Link (Optional)</span>
                  </label>
                  <p className="text-overline text-text-tertiary">
                    Open Google Maps, search your café, tap Share → Copy link, and paste it here. You can add this later from Settings.
                  </p>
                  <Input
                    ref={(el) => { step1FieldRefs.current.googleMapsUrl = el; }}
                    placeholder="https://maps.app.goo.gl/..."
                    value={formData.googleMapsUrl}
                    onChange={(e) => {
                      updateField('googleMapsUrl', e.target.value);
                      clearStep1Error('googleMapsUrl');
                    }}
                    error={step1Errors.googleMapsUrl}
                  />
                </div>

                <Input
                  ref={(el) => { step1FieldRefs.current.addressLine1 = el; }}
                  label="Address *"
                  placeholder="Building number, street address"
                  value={formData.addressLine1}
                  onChange={(e) => {
                    updateField('addressLine1', e.target.value);
                    clearStep1Error('addressLine1');
                  }}
                  error={step1Errors.addressLine1}
                  required
                />

                <Input
                  label="Area or landmark (optional)"
                  placeholder="Area, landmark, floor (e.g. Kukatpally, 2nd floor)"
                  value={formData.addressLine2}
                  onChange={(e) => updateField('addressLine2', e.target.value)}
                />

                <div className="flex flex-col gap-1.5">
                  <label className="text-h4 text-text-primary">State / UT *</label>
                  {formData.state ? (
                    <div className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3">
                      <span className="text-body text-text-primary">{formData.state}</span>
                      {!formData.city && (
                        <button
                          type="button"
                          onClick={() => updateField('state', '')}
                          className="text-caption font-semibold text-primary"
                        >
                          Change
                        </button>
                      )}
                    </div>
                  ) : (
                    <select
                      value=""
                      onChange={(e) => {
                        updateField('state', e.target.value);
                        clearStep1Error('state');
                      }}
                      className="h-11 w-full rounded-xl border border-border bg-card px-3 text-body text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="" disabled>Select your State / UT</option>
                      {INDIAN_STATES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  )}
                  {step1Errors.state && <p className="text-caption text-error" role="alert">{step1Errors.state}</p>}
                </div>

                {formData.state && (
                  <div className="flex flex-col gap-1.5">
                  <LocationSearchInput
                    label="City or town *"
                    state={formData.state}
                    value={
                      formData.city
                        // id 0 means "typed via Other" — not a real locations-table row.
                        ? { id: formData.locationId ?? 0, name: formData.city, state: formData.state, district: null, pincode: formData.pincode || null }
                        : null
                    }
                    onChange={(loc: SelectedLocation) => {
                      setFormData((prev) => ({
                        ...prev,
                        locationId: loc.id || null,
                        city: loc.name,
                        pincode: loc.pincode || prev.pincode,
                      }));
                      clearStep1Error('city');
                    }}
                    onClear={() => setFormData((prev) => ({ ...prev, locationId: null, city: '' }))}
                    error={step1Errors.city}
                  />
                  {/* Customers browse by city, so an area typed here hides the café
                      from its city's list (AdamsDen, Oct 2026). */}
                  <p className="text-caption text-text-secondary">
                    The city customers search for, like Hyderabad. Your area (like Kukatpally) goes in Address Line 2.
                  </p>
                  </div>
                )}

                <Input
                  ref={(el) => { step1FieldRefs.current.pincode = el; }}
                  label="Pincode *"
                  placeholder="560001"
                  value={formData.pincode}
                  onChange={(e) => {
                    updateField('pincode', e.target.value);
                    clearStep1Error('pincode');
                  }}
                  error={step1Errors.pincode}
                  required
                />
              </div>
            )}

            {/* STEP 2: BUSINESS VERIFICATION */}
            {step === 2 && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="font-heading text-h2 text-text-primary flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-emerald-500" />
                    <span>2. Business details and documents</span>
                  </h2>
                  <p className="text-caption text-text-secondary">Verify your business identity to build trust with gamers.</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-caption font-semibold text-text-primary">
                      Business Contact Phone Number *
                    </label>
                    <div
                      className={`flex items-center gap-2 h-10 rounded-xl border bg-card px-3 focus-within:ring-2 focus-within:ring-primary/20 ${
                        step2Errors.phoneNumber ? 'border-error' : 'border-border'
                      }`}
                    >
                      <span className="text-body text-text-secondary select-none">🇮🇳 +91</span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        placeholder="98765 43210"
                        aria-invalid={step2Errors.phoneNumber ? 'true' : undefined}
                        value={formData.phoneNumber.replace(/^\+91/, '')}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                          updateField('phoneNumber', digits ? `+91${digits}` : '');
                          if (step2Errors.phoneNumber) {
                            setStep2Errors((prev) => {
                              const { phoneNumber, ...rest } = prev;
                              return rest;
                            });
                          }
                        }}
                        className="flex-1 bg-transparent text-body text-text-primary focus:outline-none"
                      />
                    </div>
                    {step2Errors.phoneNumber && (
                      <p className="text-caption text-error" role="alert">{step2Errors.phoneNumber}</p>
                    )}
                  </div>

                  <Input
                    label="Business email (optional)"
                    placeholder="contact@esportsarena.in"
                    value={formData.email}
                    onChange={(e) => {
                      updateField('email', e.target.value);
                      if (step2Errors.email) {
                        setStep2Errors((prev) => {
                          const { email, ...rest } = prev;
                          return rest;
                        });
                      }
                    }}
                    error={step2Errors.email}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="Business PAN (optional)"
                    placeholder="ABCDE1234F"
                    value={formData.businessPan}
                    onChange={(e) => {
                      updateField('businessPan', e.target.value.toUpperCase());
                      if (step2Errors.businessPan) {
                        setStep2Errors((prev) => {
                          const { businessPan, ...rest } = prev;
                          return rest;
                        });
                      }
                    }}
                    error={step2Errors.businessPan}
                  />

                  <div className="flex flex-col gap-2">
                    <label className="text-caption font-semibold text-text-primary">
                      Do you have GST registration?
                    </label>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => updateField('hasGst', true)}
                        className={`flex-1 px-4 py-2 rounded-xl text-caption font-semibold transition-all ${
                          formData.hasGst
                            ? 'bg-primary text-white border-2 border-primary'
                            : 'bg-surface text-text-secondary border border-border hover:border-primary'
                        }`}
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          updateField('hasGst', false);
                          updateField('gstin', '');
                        }}
                        className={`flex-1 px-4 py-2 rounded-xl text-caption font-semibold transition-all ${
                          !formData.hasGst
                            ? 'bg-primary text-white border-2 border-primary'
                            : 'bg-surface text-text-secondary border border-border hover:border-primary'
                        }`}
                      >
                        No
                      </button>
                    </div>
                  </div>
                </div>

                {formData.hasGst && (
                  <Input
                    label="GSTIN *"
                    placeholder="29ABCDE1234F1Z5"
                    value={formData.gstin}
                    onChange={(e) => {
                      updateField('gstin', e.target.value.toUpperCase());
                      if (step2Errors.gstin) {
                        setStep2Errors((prev) => {
                          const { gstin, ...rest } = prev;
                          return rest;
                        });
                      }
                    }}
                    error={step2Errors.gstin}
                    required
                  />
                )}

                <Input
                  label="Link to your trade licence or registration (optional)"
                  placeholder="https://drive.google.com/... or document link"
                  value={formData.legalDocumentUrl}
                  onChange={(e) => updateField('legalDocumentUrl', e.target.value)}
                />
              </div>
            )}

            {/* STEP 3: PAYOUT DETAILS */}
            {step === 3 && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="font-heading text-h2 text-text-primary flex items-center gap-2">
                    <CreditCard className="h-5 w-5 text-emerald-500" />
                    <span>3. Payout Details</span>
                  </h2>
                  <p className="text-caption text-text-secondary">Add your UPI ID so KHEL-O knows where to send the money from your bookings.</p>
                </div>

                <Card elevation="resting" className="bg-emerald-500/5 border border-emerald-500/20 text-caption p-4">
                  <span className="font-semibold text-emerald-600 block mb-1">How you get paid</span>
                  Your earnings from every booking show on your Payouts page. Once a customer&apos;s payment clears (2–3 working days), our team sends it to the UPI ID below. Before the first payment, we&apos;ll send ₹1 to check the ID is right.
                </Card>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="UPI ID *"
                    placeholder="yourname@okhdfcbank"
                    value={formData.upiVpa}
                    onChange={(e) => {
                      updateField('upiVpa', e.target.value);
                      clearStep3Error('upiVpa');
                      clearStep3Error('confirmUpiVpa');
                    }}
                    error={step3Errors.upiVpa}
                    required
                  />
                  <Input
                    label="Type your UPI ID again *"
                    placeholder="yourname@okhdfcbank"
                    value={formData.confirmUpiVpa}
                    onChange={(e) => {
                      updateField('confirmUpiVpa', e.target.value);
                      clearStep3Error('confirmUpiVpa');
                    }}
                    error={step3Errors.confirmUpiVpa}
                    required
                  />
                </div>

                <PaymentQrField value={formData.paymentQrUrl} onChange={(url) => updateField('paymentQrUrl', url ?? '')} />

                <button
                  type="button"
                  onClick={() => setShowBankFallback((v) => !v)}
                  className="self-start text-caption font-semibold text-primary hover:underline"
                >
                  {showBankFallback ? 'Hide bank details' : '+ Add bank details (optional, recommended for larger payouts)'}
                </button>

                {showBankFallback && (
                  <div className="flex flex-col gap-4 p-4 rounded-2xl border border-border bg-surface">
                    <p className="text-overline text-text-tertiary">
                      A bank account lets us pay you by NEFT/IMPS if an amount is ever more than UPI can send at once. This is optional. If you fill in one of name, account number or IFSC, fill in all three.
                    </p>
                    <Input
                      label="Account holder name"
                      placeholder="e.g. LXG Gaming Private Limited"
                      value={formData.accountHolderName}
                      onChange={(e) => {
                        updateField('accountHolderName', e.target.value);
                        clearStep3Error('accountHolderName');
                      }}
                      error={step3Errors.accountHolderName}
                    />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Input
                        label="Bank account number"
                        name="bank-account-number"
                        autoComplete="off"
                        placeholder={formData.bankAccountNumberMasked || '9180200192847291'}
                        value={formData.bankAccountNumber}
                        onChange={(e) => {
                          updateField('bankAccountNumber', e.target.value);
                          clearStep3Error('bankAccountNumber');
                          clearStep3Error('confirmBankAccountNumber');
                        }}
                        error={step3Errors.bankAccountNumber}
                        hint={formData.bankAccountNumberMasked ? `On file: ${formData.bankAccountNumberMasked}. Leave blank to keep it, or enter a new number to replace it.` : undefined}
                      />
                      <Input
                        label="Type the account number again"
                        name="confirm-bank-account-number"
                        autoComplete="off"
                        placeholder="9180200192847291"
                        value={formData.confirmBankAccountNumber}
                        onChange={(e) => {
                          updateField('confirmBankAccountNumber', e.target.value);
                          clearStep3Error('confirmBankAccountNumber');
                        }}
                        error={step3Errors.confirmBankAccountNumber}
                      />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Input
                        label="Bank IFSC code"
                        name="bank-ifsc-code"
                        autoComplete="off"
                        placeholder="HDFC0000128"
                        value={formData.bankIfsc}
                        onChange={(e) => {
                          updateField('bankIfsc', e.target.value.toUpperCase());
                          clearStep3Error('bankIfsc');
                        }}
                        error={step3Errors.bankIfsc}
                      />
                      <Input
                        label="Bank name (optional)"
                        placeholder="e.g. HDFC Bank"
                        value={formData.bankName}
                        onChange={(e) => updateField('bankName', e.target.value)}
                      />
                    </div>
                    <div className="flex flex-col gap-2">
                      <label className="text-caption font-semibold text-text-primary">Account type (optional)</label>
                      <div className="flex gap-3">
                        {(['savings', 'current'] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => updateField('accountType', t)}
                            className={`flex-1 px-4 py-2 rounded-xl text-caption font-semibold capitalize transition-all ${
                              formData.accountType === t
                                ? 'bg-primary text-white border-2 border-primary'
                                : 'bg-surface text-text-secondary border border-border hover:border-primary'
                            }`}
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* STEP 4: HOURS & HARDWARE TIERS */}
            {step === 4 && (
              <div className="flex flex-col gap-6">
                <div>
                  <h2 className="font-heading text-h2 text-text-primary flex items-center gap-2">
                    <Monitor className="h-5 w-5 text-emerald-500" />
                    <span>4. Opening hours & setups</span>
                  </h2>
                  <p className="text-caption text-text-secondary">Add what customers can book and the price per hour. Your staff pick the exact PC or table when the customer checks in.</p>
                </div>

                <Open24Toggle
                  on={formData.openingTime === '00:00' && formData.closingTime === '00:00'}
                  onChange={(on) => {
                    updateField('openingTime', on ? '00:00' : '09:00');
                    updateField('closingTime', on ? '00:00' : '23:00');
                  }}
                />
                {!(formData.openingTime === '00:00' && formData.closingTime === '00:00') && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="Opening time *"
                    type="time"
                    required
                    value={formData.openingTime}
                    onChange={(e) => updateField('openingTime', e.target.value)}
                    error={!formData.openingTime ? 'Opening time is required' : undefined}
                  />

                  <Input
                    label="Closing time *"
                    type="time"
                    required
                    value={formData.closingTime}
                    onChange={(e) => updateField('closingTime', e.target.value)}
                    error={!formData.closingTime ? 'Closing time is required' : undefined}
                  />
                </div>
                )}

                <div className="flex flex-col gap-3">
                  <h3 className="font-heading text-h3 text-text-primary">What does your café offer?</h3>
                  <p className="text-caption text-text-secondary">
                    Set up your stations by platform — no technical specs needed, just what you have and what it costs.
                  </p>
                  <PlatformTierConfigurator
                    configs={formData.hardwareTiers}
                    onChange={(configs) => updateField('hardwareTiers', configs)}
                  />
                </div>
              </div>
            )}

            {/* STEP 5: GAMES & PHOTOS */}
            {step === 5 && (
              <div className="flex flex-col gap-6">
                <div>
                  <h2 className="font-heading text-h2 text-text-primary flex items-center gap-2">
                    <Gamepad2 className="h-5 w-5 text-emerald-500" />
                    <span>5. {relevantGamingPlatforms.length > 0 ? 'Games Supported & Photo Gallery' : 'Photo Gallery'}</span>
                  </h2>
                  <p className="text-caption text-text-secondary">Showcase your library of pre-installed games and venue photos.</p>
                </div>

                <div className="flex flex-col gap-5">
                  {relevantGamingPlatforms.length === 0 && (
                    formData.hardwareTiers.some((t) => t.tierType === 'activity') ? (
                      <div className="flex items-start gap-3 rounded-xl border border-border bg-surface p-3.5">
                        <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-500 mt-0.5" />
                        <p className="text-caption text-text-secondary">
                          You&apos;ve set up {formData.hardwareTiers.filter((t) => t.tierType === 'activity').length}{' '}
                          physical {formData.hardwareTiers.filter((t) => t.tierType === 'activity').length === 1 ? 'activity' : 'activities'}{' '}
                          (see Step 4). No gaming platform configuration is needed for a physical-activity café — add photos below.
                        </p>
                      </div>
                    ) : (
                      <div className="flex items-start gap-3 rounded-xl border border-border bg-surface p-3.5">
                        <Gamepad2 className="h-4 w-4 flex-shrink-0 text-text-secondary mt-0.5" />
                        <p className="text-caption text-text-secondary">
                          You haven&apos;t configured any gaming platforms in the previous step — add a
                          PC, PlayStation, Xbox, or Nintendo setup there to list the games you support.
                        </p>
                      </div>
                    )
                  )}
                  {relevantGamingPlatforms.map((platform) => {
                    const platformLabel = PLATFORMS.find((p) => p.value === platform)?.label || platform;
                    const presets = platform === 'other' ? [] : PRESET_GAMES_BY_PLATFORM[platform];
                    const selected = formData.supportedGames[platform] || [];
                    return (
                      <div key={platform} className="flex flex-col gap-2">
                        <label className="text-caption font-semibold text-text-primary">
                          {platformLabel} — Pre-Installed Games
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {presets.map((game) => {
                            const isSelected = selected.includes(game);
                            return (
                              <button
                                key={game}
                                type="button"
                                onClick={() => toggleGame(platform, game)}
                                className={`p-2.5 rounded-xl text-caption font-semibold flex items-center justify-between border transition-all ${
                                  isSelected
                                    ? 'bg-emerald-500/10 border-emerald-500 text-emerald-600'
                                    : 'bg-surface border-border text-text-secondary hover:bg-border/40'
                                }`}
                              >
                                <span>{game}</span>
                                {isSelected && <CheckCircle2 className="h-4 w-4 text-emerald-500" />}
                              </button>
                            );
                          })}
                          {selected
                            .filter((game) => !presets.includes(game))
                            .map((game) => (
                              <button
                                key={game}
                                type="button"
                                onClick={() => removeGame(platform, game)}
                                className="p-2.5 rounded-xl text-caption font-semibold flex items-center justify-between border bg-emerald-500/10 border-emerald-500 text-emerald-600 transition-all"
                              >
                                <span>{game}</span>
                                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                              </button>
                            ))}
                        </div>
                        <div className="flex gap-2">
                          <Input
                            placeholder="Not listed? Type a game name and add it"
                            value={customGameInput[platform] || ''}
                            onChange={(e) =>
                              setCustomGameInput((prev) => ({ ...prev, [platform]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addCustomGame(platform);
                              }
                            }}
                          />
                          <Button type="button" variant="secondary" onClick={() => addCustomGame(platform)}>
                            Add
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Draft-save (handleNext) creates a real, cafe_id-bearing Cafe
                    row (status=DRAFT) the moment the owner clicks Next past
                    Step 1, and formData.cafeId is populated from that response
                    (or from GET /onboarding/draft on reload). That's enough
                    for the existing cafe-scoped presign endpoints — reused
                    as-is here — to work during onboarding, not just after
                    approval. */}
                <div className="flex flex-col gap-2">
                  <label className="text-caption font-semibold text-text-primary">Café photos</label>
                  {!formData.cafeId ? (
                    <p className="text-caption text-text-secondary">Saving your progress — photo upload will be available in a moment.</p>
                  ) : (
                    <>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={async (e) => {
                          const files = Array.from(e.target.files || []);
                          for (const file of files) {
                            try {
                              const url = await uploadCafePhoto(formData.cafeId!, file, 'exterior');
                              setFormData((prev) => ({ ...prev, photos: [...prev.photos, url] }));
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'One of your photos failed to upload. Please try again.');
                            }
                          }
                          e.target.value = '';
                        }}
                        className="text-caption text-text-secondary"
                      />
                      {formData.photos.length > 0 && (
                        <div className="grid grid-cols-4 gap-2">
                          {formData.photos.map((url) => (
                            <div key={url} className="relative aspect-square">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={url} alt="Venue photo" className="h-full w-full rounded-lg object-cover border border-border" />
                              <button
                                type="button"
                                aria-label="Delete photo"
                                onClick={async () => {
                                  try {
                                    await deleteCafePhoto(formData.cafeId!, url);
                                    setFormData((prev) => ({ ...prev, photos: prev.photos.filter((p) => p !== url) }));
                                  } catch (err) {
                                    setError(err instanceof Error ? err.message : 'Couldn’t delete photo. Please try again.');
                                  }
                                }}
                                className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white text-xs font-bold hover:bg-black/80"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-caption font-semibold text-text-primary">Menu photos (optional)</label>
                  {!formData.cafeId ? (
                    <p className="text-caption text-text-secondary">Saving your progress — photo upload will be available in a moment.</p>
                  ) : (
                    <>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={async (e) => {
                          const files = Array.from(e.target.files || []);
                          for (const file of files) {
                            try {
                              const url = await uploadMenuPhoto(formData.cafeId!, file);
                              setFormData((prev) => ({ ...prev, menuPhotos: [...prev.menuPhotos, url] }));
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'One of your menu photos failed to upload. Please try again.');
                            }
                          }
                          e.target.value = '';
                        }}
                        className="text-caption text-text-secondary"
                      />
                      {formData.menuPhotos.length > 0 && (
                        <div className="grid grid-cols-4 gap-2">
                          {formData.menuPhotos.map((url) => (
                            <div key={url} className="relative aspect-square">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={url} alt="Menu photo" className="h-full w-full rounded-lg object-cover border border-border" />
                              <button
                                type="button"
                                aria-label="Delete photo"
                                onClick={async () => {
                                  try {
                                    const res = await deleteMenuPhoto(formData.cafeId!, url);
                                    setFormData((prev) => ({ ...prev, menuPhotos: res.menuPhotos }));
                                  } catch (err) {
                                    setError(err instanceof Error ? err.message : 'Couldn’t delete photo. Please try again.');
                                  }
                                }}
                                className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white text-xs font-bold hover:bg-black/80"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {/* STEP 6: POLICIES & REVIEW */}
            {step === 6 && (
              <div className="flex flex-col gap-6">
                <div>
                  <h2 className="font-heading text-h2 text-text-primary flex items-center gap-2">
                    <FileText className="h-5 w-5 text-emerald-500" />
                    <span>6. Rules, then check everything</span>
                  </h2>
                  <p className="text-caption text-text-secondary">Confirm details before submitting your venue for platform verification.</p>
                </div>

                <Textarea
                  label="Cancellation rule"
                  value={formData.cancellationPolicy}
                  onChange={(e) => updateField('cancellationPolicy', e.target.value)}
                />

                <div className="flex flex-col gap-4">
                  <ReviewSection title="Location" onEdit={() => setStep(1)}>
                    <ReviewRow label="Café name" value={formData.name || 'Not provided'} />
                    <ReviewRow
                      label="Address *"
                      value={`${formData.addressLine1}${formData.addressLine2 ? ', ' + formData.addressLine2 : ''}` || 'Not provided'}
                    />
                    <ReviewRow label="City or town" value={formData.city || 'Not provided'} />
                    <ReviewRow label="State" value={formData.state || 'Not provided'} />
                    <ReviewRow label="Pincode" value={formData.pincode || 'Not provided'} />
                    <ReviewRow label="Maps Link" value={formData.googleMapsUrl || 'Not provided'} />
                  </ReviewSection>

                  <ReviewSection title="Business Verification" onEdit={() => setStep(2)}>
                    <ReviewRow label="Business Phone" value={formData.phoneNumber || 'Not provided'} />
                    <ReviewRow label="Email" value={formData.email || 'Not provided'} />
                    <ReviewRow label="Business PAN" value={formData.businessPan || 'Not provided'} />
                    <ReviewRow label="GSTIN" value={formData.hasGst ? (formData.gstin || 'Not provided') : 'Not registered'} />
                    <ReviewRow label="Legal Document" value={formData.legalDocumentUrl ? 'Uploaded' : 'Not provided'} />
                  </ReviewSection>

                  <ReviewSection title="Payout" onEdit={() => setStep(3)}>
                    <ReviewRow label="Payout UPI ID" value={formData.upiVpa || 'Not provided'} />
                    {(formData.accountHolderName || formData.bankIfsc || formData.bankAccountNumber || formData.bankAccountNumberMasked) && (
                      <>
                        <ReviewRow label="Bank Account Holder" value={formData.accountHolderName || 'Not provided'} />
                        <ReviewRow
                          label="Bank account number"
                          value={formData.bankAccountNumber ? `New: ${formData.bankAccountNumber}` : (formData.bankAccountNumberMasked || 'Not provided')}
                        />
                        <ReviewRow label="Bank IFSC" value={formData.bankIfsc || 'Not provided'} />
                      </>
                    )}
                  </ReviewSection>

                  <ReviewSection title="Setups & prices" onEdit={() => setStep(4)}>
                    <ReviewRow label="Hours" value={formData.openingTime === formData.closingTime ? 'Open 24 hours' : `${formData.openingTime} – ${formData.closingTime}`} />
                    {formData.hardwareTiers.length === 0 ? (
                      <ReviewRow label="Setups" value="None added yet" />
                    ) : (
                      formData.hardwareTiers.map((t) => (
                        <ReviewRow
                          key={t.id}
                          label={
                            t.tierType === 'activity'
                              ? (t.activityKind || 'Activity')
                              : (PLATFORMS.find((p) => p.value === t.platform)?.label || t.platform || 'Resource')
                          }
                          value={`${t.model || t.tierType} · ${t.totalSeats} seats · ₹${t.pricePerHour}/hr${t.individualUnits ? ' · Individually tracked' : ''}`}
                        />
                      ))
                    )}
                  </ReviewSection>

                  <ReviewSection title="Games / Photos" onEdit={() => setStep(5)}>
                    <ReviewRow
                      label="Games"
                      value={`${Object.values(formData.supportedGames).reduce((sum, list) => sum + list.length, 0)} games across ${Object.keys(formData.supportedGames).filter((k) => formData.supportedGames[k].length > 0).length} platforms`}
                    />
                    <ReviewRow label="Café photos" value={`${formData.photos.length} uploaded`} />
                    <ReviewRow label="Menu Photos" value={`${formData.menuPhotos.length} uploaded`} />
                  </ReviewSection>
                </div>

                <label className="flex items-start gap-2.5 text-caption text-text-secondary">
                  <input
                    type="checkbox"
                    checked={agreedToOwnerTerms}
                    onChange={(e) => setAgreedToOwnerTerms(e.target.checked)}
                    required
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-border text-primary focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <span>
                    I confirm the details above are accurate and I agree to KHEL-O&apos;s{' '}
                    <a href="/owner-terms" target="_blank" className="font-semibold text-primary hover:underline">
                      Café Partner Terms &amp; Conditions
                    </a>
                    ,{' '}
                    <a href="/privacy" target="_blank" className="font-semibold text-primary hover:underline">
                      Privacy Policy
                    </a>
                    , and{' '}
                    <a href="/refund-policy" target="_blank" className="font-semibold text-primary hover:underline">
                      Cancellation &amp; Refunds Policy
                    </a>
                    .
                  </span>
                </label>
              </div>
            )}

            {/* Form Navigation Controls */}
            <div className="flex items-center justify-between border-t border-border pt-6 mt-4">
              {step > 1 ? (
                <Button type="button" variant="ghost" onClick={handleBack} className="gap-1">
                  <ChevronLeft className="h-4 w-4" />
                  <span>Back</span>
                </Button>
              ) : (
                <div />
              )}

              {step < 6 ? (
                <Button type="button" variant="primary" onClick={handleNext} className="gap-1 px-6">
                  <span>Next Step</span>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  onClick={() => handleSubmit()}
                  isLoading={isSubmitting}
                  loadingText="Submitting Application..."
                  className="gap-2 px-8 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold"
                >
                  <ShieldCheck className="h-5 w-5" />
                  <span>Submit Café Application</span>
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
