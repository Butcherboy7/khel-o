from typing import Dict, List, Optional, Tuple, Any
from app.core.demo import not_demo_cafe
from uuid import UUID
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, update, and_
from app.models.review import Review
from app.models.user import User
from app.models.cafe import Cafe
from app.repositories.base import BaseRepository

class ReviewRepository(BaseRepository[Review]):
    def __init__(self, db: AsyncSession):
        super().__init__(Review, db)

    async def get_by_id(self, review_id: UUID) -> Optional[Review]:
        result = await self.db.execute(select(Review).where(Review.id == review_id))
        return result.scalars().first()

    async def get_by_booking_id(self, booking_id: UUID) -> Optional[Review]:
        result = await self.db.execute(select(Review).where(Review.booking_id == booking_id))
        return result.scalars().first()

    async def get_by_gamer_id(self, gamer_id: UUID) -> List[Review]:
        result = await self.db.execute(
            select(Review).where(Review.gamer_id == gamer_id).order_by(Review.created_at.desc())
        )
        return list(result.scalars().all())

    async def get_by_cafe_id(
        self,
        cafe_id: UUID,
        page: int = 1,
        limit: int = 20,
        include_hidden: bool = False,
        subject: Optional[str] = None,
    ) -> Tuple[List[Tuple[Review, str]], int]:
        stmt = select(Review, User.full_name).join(User, Review.gamer_id == User.id)
        
        # A café's own reviews exclude event reviews; an event page asks for its own subject.
        filters = [Review.cafe_id == cafe_id, Review.subject == subject if subject else Review.subject.is_(None)]
        if not include_hidden:
            filters.append(Review.is_visible == True)

        stmt = stmt.where(and_(*filters)).order_by(Review.created_at.desc())

        count_stmt = select(func.count()).select_from(stmt.subquery())
        total_result = await self.db.execute(count_stmt)
        total = total_result.scalar() or 0

        offset = (page - 1) * limit
        paginated_stmt = stmt.offset(offset).limit(limit)
        result = await self.db.execute(paginated_stmt)
        rows = result.all()

        items = []
        for row in rows:
            review_obj = row[0]
            full_name = row[1] or "Gamer"
            first_name = full_name.split()[0]
            items.append((review_obj, first_name))

        return items, total

    async def get_all_admin(
        self,
        cafe_id: Optional[UUID] = None,
        page: int = 1,
        limit: int = 20
    ) -> Tuple[List[Tuple[Review, str, str]], int]:
        # Admin moderation spans every café, so unlike get_by_cafe_id (where the
        # café is already known from context) each row here must carry its own
        # café name -- otherwise the moderation list is a wall of interchangeable
        # comments with no way to tell which venue any of them belongs to.
        stmt = (
            select(Review, User.full_name, Cafe.name)
            .join(User, Review.gamer_id == User.id)
            .join(Cafe, Review.cafe_id == Cafe.id)
        )
        stmt = stmt.where(not_demo_cafe())
        if cafe_id:
            stmt = stmt.where(Review.cafe_id == cafe_id)
        stmt = stmt.order_by(Review.created_at.desc())

        count_stmt = select(func.count()).select_from(stmt.subquery())
        total_result = await self.db.execute(count_stmt)
        total = total_result.scalar() or 0

        offset = (page - 1) * limit
        paginated_stmt = stmt.offset(offset).limit(limit)
        result = await self.db.execute(paginated_stmt)
        rows = result.all()

        items = []
        for row in rows:
            review_obj = row[0]
            full_name = row[1] or "Gamer"
            first_name = full_name.split()[0]
            cafe_name = row[2]
            items.append((review_obj, first_name, cafe_name))

        return items, total

    async def get_average_rating_and_count(self, cafe_id: UUID) -> Tuple[float, int]:
        stmt = select(
            func.avg(Review.rating),
            func.count(Review.id)
        ).where(
            Review.cafe_id == cafe_id,
            Review.is_visible == True,
            Review.subject.is_(None),
        )
        res = await self.db.execute(stmt)
        row = res.first()
        if not row or row[0] is None:
            return 0.0, 0
        avg_rating = round(float(row[0]), 1)
        total_count = int(row[1])
        return avg_rating, total_count

    async def get_average_ratings_for_cafes(self, cafe_ids: List[UUID]) -> Dict[UUID, Tuple[float, int]]:
        """Batched form of get_average_rating_and_count — one GROUP BY query
        for a whole page of cafés instead of one query per café."""
        if not cafe_ids:
            return {}
        stmt = select(
            Review.cafe_id,
            func.avg(Review.rating),
            func.count(Review.id)
        ).where(
            Review.cafe_id.in_(cafe_ids),
            Review.is_visible == True,
            Review.subject.is_(None),
        ).group_by(Review.cafe_id)
        res = await self.db.execute(stmt)
        return {
            row[0]: (round(float(row[1]), 1), int(row[2]))
            for row in res.all()
        }

    async def create(self, review_data: dict[str, Any] | Review) -> Review:
        if isinstance(review_data, Review):
            review_obj = review_data
        else:
            review_obj = Review(**review_data)
        self.db.add(review_obj)
        await self.db.commit()
        await self.db.refresh(review_obj)
        return review_obj

    async def toggle_visibility(self, review_id: UUID, is_visible: bool) -> Optional[Review]:
        review = await self.get_by_id(review_id)
        if not review:
            return None
        review.is_visible = is_visible
        await self.db.commit()
        await self.db.refresh(review)
        return review

    async def get_walk_in_review(self, cafe_id: UUID, gamer_id: UUID, subject: Optional[str] = None) -> Optional[Review]:
        """This person's review of this café that isn't tied to a real
        booking (one per person per café)."""
        from app.models.booking import Booking

        stmt = select(Review).where(
            Review.cafe_id == cafe_id,
            Review.gamer_id == gamer_id,
            ~Review.booking_id.in_(select(Booking.id)),
            Review.subject == subject if subject else Review.subject.is_(None),
        )
        return (await self.db.execute(stmt)).scalars().first()

    async def set_owner_reply(self, review_id: UUID, reply: str) -> Optional[Review]:
        from datetime import datetime, timezone
        review = await self.get_by_id(review_id)
        if not review:
            return None
        review.owner_reply = reply
        review.owner_replied_at = datetime.now(timezone.utc)
        await self.db.commit()
        await self.db.refresh(review)
        return review
