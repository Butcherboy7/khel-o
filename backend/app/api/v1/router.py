from fastapi import APIRouter

from app.api.v1.auth import router as auth_router
from app.api.v1.cafes import router as cafes_router
from app.api.v1.waitlist import router as waitlist_router
from app.api.v1.waitlist_public import router as waitlist_public_router
from app.api.v1.hardware_tiers import router as hardware_tiers_router
from app.api.v1.bookings import router as bookings_router
from app.api.v1.payments import router as payments_router
from app.api.v1.promotions import router as promotions_router
from app.api.v1.owner import router as owner_router
from app.api.v1.owner_guide import router as owner_guide_router
from app.api.v1.seo import router as seo_router
from app.api.v1.owner_payouts import router as owner_payouts_router
from app.api.v1.reviews import router as reviews_router
from app.api.v1.admin import router as admin_router
from app.api.v1.admin_analytics import router as admin_analytics_router
from app.api.v1.admin_cafe_payouts import router as admin_cafe_payouts_router
from app.api.v1.admin_booking_soon import router as admin_booking_soon_router
from app.api.v1.admin_search import router as admin_search_router
from app.api.v1.admin_pulse import router as admin_pulse_router
from app.api.v1.admin_behaviour import router as admin_behaviour_router
from app.api.v1.nudge import router as nudge_router
from app.api.v1.notifications import router as notifications_router
from app.api.v1.rewards import router as rewards_router
from app.api.v1.support import router as support_router
from app.api.v1.analytics import router as analytics_router
from app.api.v1.contact import router as contact_router, admin_router as admin_contact_router
from app.api.v1.locations import router as locations_router
from app.api.v1.owner_intros import router as owner_intros_router
from app.api.v1.careers import public_router as careers_router, admin_router as admin_careers_router
from app.api.v1.cafe_suggestions import public_router as cafe_suggestions_router, admin_router as admin_cafe_suggestions_router
from app.api.v1.product_feedback import public_router as feedback_router, admin_router as admin_feedback_router
from app.api.v1.gta6_requests import router as gta6_requests_router, admin_router as admin_gta6_requests_router
from app.api.v1.lead_requests import router as lead_requests_router, admin_router as admin_lead_desk_router
from app.api.v1.admin_inbox import router as admin_inbox_router
from app.api.v1.acquisition import router as acquisition_router, admin_router as admin_acquisition_router
from app.api.v1.launch_list import public_router as launch_list_router, admin_router as admin_launch_list_router
from app.api.v1.challenges import public_router as challenges_router, admin_router as admin_challenges_router
from app.api.v1.challenge_teams import public_router as team_challenges_router, admin_router as admin_team_challenges_router
from app.api.v1.community import router as community_router, admin_router as community_admin_router
from app.api.v1.admin_reviews import router as admin_reviews_router
from app.api.v1.admin_whatsapp import router as admin_whatsapp_router
from app.api.v1.admin_cafe_edit import router as admin_cafe_edit_router
from app.api.v1.tournament_interest import router as tournament_interest_router, admin_router as tournament_interest_admin_router
from app.api.v1.instagram import public_router as instagram_router, admin_router as instagram_admin_router
from app.api.v1.counter import router as counter_router
from app.api.v1.owner_form import intern_router as owner_form_intern_router, public_router as owner_form_public_router, apply_router as owner_apply_router
from app.api.v1.drops import public_router as drops_public_router, owner_router as drops_owner_router, admin_router as drops_admin_router
from app.api.v1.marketing_campaigns import public_router as campaign_links_router, admin_router as marketing_campaigns_router

api_router = APIRouter()

api_router.include_router(auth_router, prefix="/auth", tags=["Auth"])
api_router.include_router(cafes_router, prefix="/cafes", tags=["Cafés"])
api_router.include_router(waitlist_router, prefix="/cafes", tags=["Café Waitlist"])
api_router.include_router(waitlist_public_router, prefix="/waitlist", tags=["Café Waitlist"])
api_router.include_router(hardware_tiers_router, prefix="/hardware-tiers", tags=["Hardware Tiers"])
api_router.include_router(bookings_router, prefix="/bookings", tags=["Bookings"])
api_router.include_router(payments_router, prefix="/payments", tags=["Payments"])
api_router.include_router(promotions_router, prefix="/promotions", tags=["Promotions"])
api_router.include_router(owner_guide_router, prefix="/owner/guide", tags=["Owner Guide"])
api_router.include_router(seo_router, prefix="/seo", tags=["SEO"])
api_router.include_router(owner_router, prefix="/owner", tags=["Owner Dashboard"])
api_router.include_router(owner_payouts_router, prefix="/owner/payouts", tags=["Owner Payouts"])
api_router.include_router(reviews_router, prefix="/reviews", tags=["Reviews"])
api_router.include_router(admin_router, prefix="/admin", tags=["Admin"])
api_router.include_router(nudge_router, prefix="/nudge", tags=["Nudge"])
api_router.include_router(admin_behaviour_router, prefix="/admin/behaviour", tags=["Admin Behaviour"])
api_router.include_router(admin_analytics_router, prefix="/admin/analytics", tags=["Admin Analytics"])
api_router.include_router(admin_cafe_payouts_router, prefix="/admin/cafe-payouts", tags=["Admin Café Payouts"])
api_router.include_router(admin_booking_soon_router, prefix="/admin/booking-soon", tags=["Admin Booking Soon"])
api_router.include_router(admin_search_router, prefix="/admin/search", tags=["Admin Search"])
api_router.include_router(admin_pulse_router, prefix="/admin/pulse", include_in_schema=False)
api_router.include_router(notifications_router, tags=["Notifications"])
api_router.include_router(rewards_router, tags=["Rewards"])
api_router.include_router(support_router, tags=["Support"])
api_router.include_router(analytics_router, prefix="/analytics", tags=["Analytics"])
api_router.include_router(contact_router, tags=["Contact"])
api_router.include_router(admin_contact_router)
api_router.include_router(owner_intros_router)
api_router.include_router(launch_list_router)
api_router.include_router(cafe_suggestions_router)
api_router.include_router(admin_cafe_suggestions_router)
api_router.include_router(feedback_router)
api_router.include_router(admin_feedback_router)
api_router.include_router(gta6_requests_router)
api_router.include_router(admin_gta6_requests_router)
api_router.include_router(lead_requests_router)
api_router.include_router(admin_lead_desk_router)
api_router.include_router(acquisition_router)
api_router.include_router(careers_router)
api_router.include_router(admin_careers_router)
api_router.include_router(admin_acquisition_router)
api_router.include_router(admin_inbox_router)
api_router.include_router(admin_launch_list_router)
api_router.include_router(campaign_links_router)
api_router.include_router(marketing_campaigns_router)
api_router.include_router(team_challenges_router)
api_router.include_router(admin_team_challenges_router)
api_router.include_router(challenges_router)
api_router.include_router(admin_challenges_router)
api_router.include_router(community_router)
api_router.include_router(community_admin_router)
api_router.include_router(admin_reviews_router)
api_router.include_router(admin_whatsapp_router)
api_router.include_router(admin_cafe_edit_router)
api_router.include_router(tournament_interest_router)
api_router.include_router(tournament_interest_admin_router)
api_router.include_router(instagram_router)
api_router.include_router(instagram_admin_router)
api_router.include_router(counter_router)
api_router.include_router(owner_form_intern_router)
api_router.include_router(owner_form_public_router)
api_router.include_router(owner_apply_router)
api_router.include_router(drops_public_router)
api_router.include_router(drops_owner_router)
api_router.include_router(drops_admin_router)
api_router.include_router(locations_router, prefix="/locations", tags=["Locations"])

@api_router.get("/status", tags=["Status"])
async def get_v1_status():
    return {"message": "KHEL-O API v1 Operational"}

# Alias for consistent module importing
router = api_router
