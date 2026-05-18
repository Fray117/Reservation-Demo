import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common'
import { AuthGuard } from '../auth/auth.guard'
import { CurrentUser } from '../auth/current-user.decorator'
import { SeatsService } from './seats.service'

@Controller('api/seats')
export class SeatsController {
	constructor(private readonly seats: SeatsService) {}

	@Get()
	list() {
		return this.seats.list()
	}

	@Post(':id/hold')
	@UseGuards(AuthGuard)
	hold(@Param('id') id: string, @CurrentUser() user: { id: string }) {
		return this.seats.holdSeat(id, user.id)
	}

	@Post(':id/confirm')
	@UseGuards(AuthGuard)
	confirmHold(@Param('id') id: string, @CurrentUser() user: { id: string }) {
		return this.seats.confirmSeat(id, user.id)
	}
}
