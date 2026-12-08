import logging
import math
from typing import List, Optional, Dict, Any
from uuid import UUID, uuid4
from app.repositories.cafe_repository import CafeRepository
from app.repositories.hardware_tier_repository import HardwareTierRepository
from app.repositories.hardware_tier_unit_repository import HardwareTierUnitRepository
from app.repositories.promotion_repository import PromotionRepository
from app.repositories.review_repository import ReviewRepository
from app.repositories.user_repository import UserRepository
from app.services.promotion_service import PromotionService
from app.schemas.cafe import CafeCreateRequest, CafeUpdateRequest, CafeResponse, CafeListItem, CafeListResponse
from app.schemas.hardware_tier import HardwareTierResponse
from app.schemas.review import ReviewResponse
from app.schemas.user import UserResponse
from app.schemas.admin import AdminCafeDetailResponse
from app.models.cafe import Cafe, VerificationStatus
from app.models.user import User, UserRole
from app.core.exceptions import NotFoundException, ForbiddenException, ValidationException

logger = logging.getLogger(__name__)

class CafeService:
    def __init__(
        self,
        cafe_repo: CafeRepository,
        tier_repo: Optional[HardwareTierRepository] = None,
        promo_repo: Optional[PromotionRepository] = None,
        review_repo: Optional[ReviewRepository] = None,
        user_repo: Optional[UserRepository] = None,
        unit_repo: Optional[HardwareTierUnitRepository] = None
    ):
        self.cafe_repo = cafe_repo
        self.tier_repo = tier_repo
        self.promo_repo = promo_repo
        self.review_repo = review_repo
        self.user_repo = user_repo
        self.unit_repo = unit_repo

    async def create_cafe(self, owner_id: UUID, cafe_in: CafeCreateRequest) -> CafeResponse:
        cafe_dict = cafe_in.model_dump()
        cafe_dict["id"] = uuid4()
        cafe_dict["owner_id"] = owner_id
        cafe_dict["verification_status"] = VerificationStatus.PENDING
        cafe_dict["is_active"] = True

        created = await self.cafe_repo.create(cafe_dict)
        return await self._build_cafe_response(created)

    async def get_cafe(self, cafe_id: UUID, current_user: Optional[User] = None) -> CafeResponse:
        cafe = await self.cafe_repo.get_by_id(cafe_id)
        if not cafe:
            raise NotFoundException(message="Café not found", error_code="CAFE_NOT_FOUND")

        # Business rule: If café is not verified or not active, return 404 unless owner or admin
        if cafe.verification_status != VerificationStatus.VERIFIED or not cafe.is_active:
            is_allowed = False
            if current_user:
                if current_user.role == UserRole.ADMIN or str(cafe.owner_id) == str(current_user.id):
                    is_allowed = True
            if not is_allowed:
                raise NotFoundException(message="Café not found", error_code="CAFE_NOT_FOUND")

        return await self._build_cafe_response(cafe)

    async def _build_cafe_response(self, cafe: Cafe, response_cls: type = CafeResponse) -> Any:
        tiers_res: List[HardwareTierResponse] = []
        if self.tier_repo:
            active_tiers = await self.tier_repo.get_by_cafe_id(cafe.id, active_only=True)
            tiers_res = [HardwareTierResponse.model_validate(t) for t in active_tiers]

            if self.unit_repo and tiers_res:
                units_by_tier = await self.unit_repo.list_by_tier_ids([t.id for t in tiers_res])
                for t in tiers_res:
                    t.tracking_mode = "individual" if (getattr(t.tier_type, "value", t.tier_type) == "activity" and units_by_tier.get(t.id)) else "pooled"

        active_promos = []
        if self.promo_repo:
            promo_service = PromotionService(self.promo_repo, tier_repo=self.tier_repo)
            active_promos = await promo_service.get_active_promotions_for_cafe(cafe.id)

            # Mirror HardwareTierService.get_cafe_tiers' per-tier promo matching so the
            # café detail page (which renders tiers from here, not from /tiers) can show
            # the same offer badge on each tier the owner's promotion applies to.
            for t in tiers_res:
                t.active_promotion = PromotionService.pick_for_tier(active_promos, t.id, t.name)
                if t.coop_enabled:
                    t.coop_promotion = PromotionService.pick_coop_for_tier(active_promos, t.id)

        avg_rating, total_revs = 0.0, 0
        recent_revs: List[ReviewResponse] = []
        if self.review_repo:
            avg_rating, total_revs = await self.review_repo.get_average_rating_and_count(cafe.id)
            items_tuples, _ = await self.review_repo.get_by_cafe_id(cafe.id, page=1, limit=5, include_hidden=False)
            for r, fn in items_tuples:
                rd = {
                    "id": r.id,
                    "cafe_id": r.cafe_id,
                    "gamer_id": r.gamer_id,
                    "booking_id": r.booking_id,
                    "rating": r.rating,
                    "comment": r.comment,
                    "is_visible": r.is_visible,
                    "gamer_name": fn,
                    "created_at": r.created_at,
                    "updated_at": r.updated_at
                }
                recent_revs.append(ReviewResponse.model_validate(rd))

        resp = response_cls.model_validate(cafe)
        resp.tiers = tiers_res
        resp.active_promotions = active_promos
        resp.recent_reviews = recent_revs
        resp.average_rating = avg_rating
        resp.total_reviews = total_revs

        # Customer/owner-facing café response only: only show games for
        # platforms the café currently has an active gaming tier for. A café
        # that dropped its last PC/console tier (e.g. went activity-only)
        # shouldn't keep showing Dota/CS to customers — but we don't touch
        # the stored cafe.supported_games itself, so if a matching gaming
        # tier comes back later the owner's old game list reappears in
        # Café Settings instead of being permanently lost. Admin's detail
        # view (AdminCafeDetailResponse) intentionally bypasses this filter —
        # admin review must see the raw submitted data, not a trimmed view.
        if response_cls is CafeResponse and getattr(resp, "supported_games", None):
            active_gaming_platforms = {
                t.platform for t in tiers_res if t.tier_type != "activity" and t.platform
            }
            resp.supported_games = {
                platform: games
                for platform, games in resp.supported_games.items()
                if platform in active_gaming_platforms
            }

        # GTA 6 leads the games row of every café that has a console which runs it (PS5 / Xbox Series), because
        # that is the game players are searching for. Computed for the customer response only: the café's own
        # saved game list is never changed, and a café with no such console never claims it.
        if response_cls is CafeResponse:
            from app.core.game_platforms import fit, rule_for
            rule = rule_for("GTA 6")
            runs_on: list[str] = []
            for t in tiers_res:
                plat = getattr(t.platform, "value", t.platform)
                if not plat or t.tier_type == "activity" or plat in runs_on:
                    continue
                if fit(rule, plat, t.specs, t.name, getattr(t, "model", None), t.tier_type) == "yes":
                    runs_on.append(plat)
            if runs_on:
                games = dict(resp.supported_games or {})
                for plat in runs_on:
                    kept = [g for g in games.get(plat, []) if rule_for(g) is None]
                    games[plat] = ["GTA 6"] + kept
                resp.supported_games = games

        if hasattr(resp, "owner") and getattr(resp, "owner", None) is None and self.user_repo:
            owner_obj = await self.user_repo.get_by_id(cafe.owner_id)
            if owner_obj:
                resp.owner = UserResponse.model_validate(owner_obj)

        if hasattr(resp, "bank_account_number") and getattr(resp, "bank_account_number", None) is None:
            from app.models.owner_payout_account import OwnerPayoutAccount
            from sqlalchemy import select
            stmt_payout = select(OwnerPayoutAccount).where(OwnerPayoutAccount.owner_id == cafe.owner_id)
            res_payout = await self.cafe_repo.db.execute(stmt_payout)
            payout_acc = res_payout.scalars().first()
            if payout_acc:
                # Masked value only — the encrypted account number is never
                # decrypted for an API response. The old plaintext
                # details["full_account"] fallback is retired entirely.
                resp.bank_account_number = payout_acc.bank_account_number_masked
                resp.bank_ifsc = payout_acc.bank_ifsc
                resp.account_holder_name = payout_acc.account_holder_name
                if hasattr(resp, "upi_vpa"):
                    resp.upi_vpa = payout_acc.upi_vpa
                if hasattr(resp, "payment_qr_url"):
                    resp.payment_qr_url = payout_acc.payment_qr_url
                if hasattr(resp, "payout_verification_status"):
                    resp.payout_verification_status = payout_acc.payout_verification_status
                if hasattr(resp, "verified_name"):
                    resp.verified_name = payout_acc.verified_name

        return resp

    async def update_cafe(self, cafe_id: UUID, owner_id: UUID, update_data: CafeUpdateRequest) -> CafeResponse:
        cafe = await self.cafe_repo.get_by_id(cafe_id)
        if not cafe:
            raise NotFoundException(message="Café not found", error_code="CAFE_NOT_FOUND")
        
        if str(cafe.owner_id) != str(owner_id):
            raise ForbiddenException(message="You can only update your own café", error_code="FORBIDDEN")

        if cafe.verification_status == VerificationStatus.SUSPENDED:
            raise ForbiddenException(
                message="Suspended cafés cannot be modified or reactivated by owners. Please contact admin.",
                error_code="CAFE_SUSPENDED"
            )

        update_dict = update_data.model_dump(exclude_unset=True)
        updated = await self.cafe_repo.update(cafe_id, update_dict)
        return await self._build_cafe_response(updated)

    async def list_cafes(
        self,
        city: Optional[str] = None,
        query: Optional[str] = None,
        min_price: Optional[float] = None,
        max_price: Optional[float] = None,
        amenities: Optional[List[str]] = None,
        activity_kind: Optional[str] = None,
        activity: Optional[str] = None,
        style: Optional[str] = None,
        waiting: Optional[bool] = None,
        page: int = 1,
        limit: int = 20
    ) -> Dict[str, Any]:
        limit = min(limit, 50)
        items_dict, total = await self.cafe_repo.search_verified(
            city=city,
            query=query,
            min_price=min_price,
            max_price=max_price,
            amenities=amenities,
            activity_kind=activity_kind,
            activity=activity,
            style=style,
            waiting=waiting,
            page=page,
            limit=limit
        )

        ratings_by_cafe: Dict[UUID, Any] = {}
        if self.review_repo:
            cafe_ids = [item["id"] for item in items_dict if item.get("id")]
            ratings_by_cafe = await self.review_repo.get_average_ratings_for_cafes(cafe_ids)

        offers_by_cafe: Dict[UUID, Any] = {}
        if self.promo_repo:
            offers_by_cafe = await PromotionService(self.promo_repo).best_offers_for_cafes(
                [item["id"] for item in items_dict if item.get("id")]
            )

        items: List[CafeListItem] = []
        for item in items_dict:
            c_id = item.get("id")
            if c_id in offers_by_cafe:
                item["has_active_promotion"] = True
                item["best_offer"] = offers_by_cafe[c_id]
            if c_id in ratings_by_cafe:
                avg_r, tot_r = ratings_by_cafe[c_id]
                item["average_rating"] = avg_r
                item["total_reviews"] = tot_r
            elif c_id and self.review_repo:
                item["average_rating"] = 0.0
                item["total_reviews"] = 0
            items.append(CafeListItem.model_validate(item))

        total_pages = math.ceil(total / limit) if total > 0 else 0

        return {
            "items": items,
            "total": total,
            "page": page,
            "pageSize": limit,
            "totalPages": total_pages
        }

    search_cafes = list_cafes

    async def get_pending_cafes(self, page: int = 1, limit: int = 20) -> Dict[str, Any]:
        items, total = await self.cafe_repo.get_pending_verification(page=page, limit=limit)
        limit = min(limit, 50)
        rendered_items = []
        for c in items:
            try:
                rendered_items.append(await self._build_cafe_response(c, response_cls=AdminCafeDetailResponse))
            except Exception:
                logger.error("Skipping unrenderable pending café %s", c.id, exc_info=True)
        total_pages = math.ceil(total / limit) if total > 0 else 0
        return {
            "items": rendered_items,
            "total": total,
            "page": page,
            "pageSize": limit,
            "totalPages": total_pages
        }

    async def verify_cafe(self, cafe_id: UUID, admin_id: UUID, status: VerificationStatus) -> CafeResponse:
        cafe = await self.cafe_repo.get_by_id(cafe_id)
        if not cafe:
            raise NotFoundException(message="Café not found", error_code="CAFE_NOT_FOUND")

        updated = await self.cafe_repo.update_verification_status(cafe_id, status)
        return await self._build_cafe_response(updated)
