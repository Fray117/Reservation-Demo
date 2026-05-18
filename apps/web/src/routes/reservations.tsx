import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { authClient } from '#/lib/auth-client'

export const Route = createFileRoute('/reservations')({
	beforeLoad: async () => {
		const session = await authClient.getSession()
		if (!session.data) {
			throw new Error('Unauthenticated')
		}
	},
	errorComponent: () => {
		const navigate = useNavigate()
		useEffect(() => {
			void navigate({ to: '/login' })
		}, [navigate])
		return null
	},
	component: Reservations,
})

interface Reservation {
	id: string
	seatId: string
	seatLabel: string
	status: 'pending' | 'confirmed' | 'refunded' | 'cancelled' | 'expired'
	createdAt: string
	confirmedAt: string | null
	stripeSessionId: string
	stripePaymentIntent: string | null
	needsManualReview: boolean
}

function statusBadge(status: Reservation['status']) {
	if (status === 'confirmed') {
		return (
			<span className="text-xs font-medium px-2 py-0.5 bg-green-100 text-green-800">
				Confirmed
			</span>
		)
	}
	if (status === 'pending') {
		return (
			<span className="text-xs font-medium px-2 py-0.5 bg-yellow-100 text-yellow-800">
				Pending
			</span>
		)
	}
	if (status === 'expired') {
		return (
			<span className="text-xs font-medium px-2 py-0.5 bg-neutral-100 text-neutral-500">
				Expired
			</span>
		)
	}
	if (status === 'cancelled') {
		return (
			<span className="text-xs font-medium px-2 py-0.5 bg-neutral-100 text-neutral-500">
				Cancelled
			</span>
		)
	}
	return (
		<span className="text-xs font-medium px-2 py-0.5 bg-red-100 text-red-800">
			Refunded
		</span>
	)
}

function ReservationCard({ reservation }: { reservation: Reservation }) {
	const [resuming, setResuming] = useState(false)

	const handleResumePayment = async () => {
		setResuming(true)
		try {
			const res = await fetch(`/api/reservations/${reservation.id}/resume-payment`, {
				method: 'POST',
				credentials: 'include',
			})
			if (res.ok) {
				const data = (await res.json()) as { url: string }
				window.location.href = data.url
			} else if (res.status === 409) {
				const data = (await res.json()) as { statusCode: number, message: string }
				alert(data.message)
			}
		} catch {
			// silently fail
		} finally {
			setResuming(false)
		}
	}

	return (
		<div className="border border-neutral-300 p-6 flex flex-col gap-3">
			<div className="flex justify-between items-start">
				<div>
					<h3 className="font-semibold text-neutral-900">{reservation.seatLabel}</h3>
					<p className="text-sm text-neutral-500">
						{new Date(reservation.createdAt).toLocaleDateString()}
					</p>
				</div>
				{statusBadge(reservation.status)}
			</div>

			{reservation.status === 'confirmed' && reservation.confirmedAt && (
				<p className="text-sm text-neutral-600">
					Confirmed on {new Date(reservation.confirmedAt).toLocaleDateString()}
				</p>
			)}

			{reservation.needsManualReview && (
				<p className="text-sm text-yellow-700 bg-yellow-50 p-2 border border-yellow-200">
					⚠️ Needs manual review - contact support
				</p>
			)}

			{reservation.status === 'pending' && (
				<button
					onClick={handleResumePayment}
					disabled={resuming}
					className="mt-2 px-4 py-2 bg-neutral-900 text-white text-sm font-medium hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
				>
					{resuming ? 'Loading...' : 'Complete Payment'}
				</button>
			)}
		</div>
	)
}

function Reservations() {
	const { data: reservations, isLoading, error } = useQuery<Reservation[]>({
		queryKey: ['reservations'],
		queryFn: () =>
			fetch('/api/reservations', { credentials: 'include' }).then((r) => r.json()),
	})

	return (
		<div className="max-w-2xl mx-auto px-6 py-10">
			<div className="flex justify-between items-center mb-6">
				<h1 className="text-2xl font-bold text-neutral-900">My Reservations</h1>
				<Link
					to={'/seats'}
					className="text-sm text-neutral-600 hover:text-neutral-900 underline"
				>
					Back to Seats
				</Link>
			</div>

			{isLoading && (
				<div className="space-y-4">
					{[1, 2].map((i) => (
						<div key={i} className="h-32 bg-neutral-100 animate-pulse" />
					))}
				</div>
			)}

			{error && (
				<p className="text-sm text-red-600">
					Failed to load reservations. Please refresh.
				</p>
			)}

			{reservations && reservations.length === 0 && (
				<div className="text-center py-12">
					<p className="text-neutral-600 mb-4">No reservations yet</p>
					<Link
						to="/seats"
						className="px-4 py-2 bg-neutral-900 text-white text-sm font-medium hover:bg-neutral-800"
					>
						Book a Seat
					</Link>
				</div>
			)}

			{reservations && reservations.length > 0 && (
				<div className="space-y-4">
					{reservations.map((reservation) => (
						<ReservationCard key={reservation.id} reservation={reservation} />
					))}
				</div>
			)}
		</div>
	)
}
