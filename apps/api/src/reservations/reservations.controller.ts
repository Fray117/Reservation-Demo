import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common'
import { AuthGuard } from '../auth/auth.guard'
import { CurrentUser } from '../auth/current-user.decorator'
import { ReservationsService } from './reservations.service'

@Controller('api/reservations')
@UseGuards(AuthGuard)
export class ReservationsController {
	constructor(private readonly service: ReservationsService) {}

	@Get()
	list(@CurrentUser() user: { id: string }) {
		return this.service.listUserReservations(user.id)
	}

	@Get('by-session/:sessionId')
	bySession(
		@Param('sessionId') sessionId: string,
		@CurrentUser() user: { id: string },
	) {
		return this.service.getBySessionId(sessionId, user.id)
	}

	@Post(':id/resume-payment')
	resumePayment(
		@Param('id') id: string,
		@CurrentUser() user: { id: string },
	) {
		return this.service.resumePayment(id, user.id)
	}

	@Post('cancel-by-session/:sessionId')
	cancelBySession(
		@Param('sessionId') sessionId: string,
		@CurrentUser() user: { id: string },
	) {
		return this.service.cancelReservation(sessionId, user.id)
	}
}
