import { Module } from '@nestjs/common'
import { ReservationsController } from './reservations.controller'
import { ReservationsService } from './reservations.service'
import { SeatsModule } from '../seats/seats.module'
import { CheckoutModule } from '../checkout/checkout.module'

@Module({
	imports: [SeatsModule, CheckoutModule],
	controllers: [ReservationsController],
	providers: [ReservationsService],
})
export class ReservationsModule {}
