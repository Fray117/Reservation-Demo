import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState, useEffect } from 'react'
import { authClient } from '#/lib/auth-client'

export const Route = createFileRoute('/seats')({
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
	component: Seats,
})

type SeatStatus = 'available' | 'pending' | 'reserved'

interface Seat {
	id: string
	label: string
	status: SeatStatus
	heldUntil?: string
}

function statusBadge(status: SeatStatus) {
	if (status === 'available') {
		return (
			<span className="text-xs font-medium px-2 py-0.5 bg-green-100 text-green-800">
				Available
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
	return (
		<span className="text-xs font-medium px-2 py-0.5 bg-red-100 text-red-800">
			Reserved
		</span>
	)
}

function useCountdown(heldUntil: string) {
	const [remaining, setRemaining] = useState(() =>
		Math.max(0, Math.floor((new Date(heldUntil).getTime() - Date.now()) / 1000)),
	)
	useEffect(() => {
		const tick = () =>
			setRemaining(
				Math.max(0, Math.floor((new Date(heldUntil).getTime() - Date.now()) / 1000)),
			)
		tick()
		const id = setInterval(tick, 1000)
		return () => clearInterval(id)
	}, [heldUntil])
	return remaining
}

function Countdown({ heldUntil }: { heldUntil: string }) {
	const remaining = useCountdown(heldUntil)
	if (remaining === 0) return null
	const mins = Math.floor(remaining / 60)
	const secs = remaining % 60
	return (
		<span className="text-xs text-neutral-500">
			Hold expires in {mins}:{String(secs).padStart(2, '0')}
		</span>
	)
}

interface HeldSeat {
	seatId: string
	label: string
	heldUntil: string
}

function SeatCard({
	seat,
	onHold,
}: {
	seat: Seat
	onHold: (held: HeldSeat) => void
}) {
	const [loading, setLoading] = useState(false)

	const handleClick = async () => {
		if (seat.status !== 'available') return
		setLoading(true)
		try {
			const res = await fetch(`/api/seats/${seat.id}/hold`, {
				method: 'POST',
				credentials: 'include',
			})
			if (!res.ok) throw new Error('Hold failed')
			const data = (await res.json()) as { heldUntil: string; label: string }
			onHold({ seatId: seat.id, label: data.label, heldUntil: data.heldUntil })
		} catch {
			// silently fail — query will refetch and show updated status
		} finally {
			setLoading(false)
		}
	}

	const clickable = seat.status === 'available'

	return (
		<button
			onClick={handleClick}
			disabled={!clickable || loading}
			className={[
				'flex flex-col gap-2 p-6 border text-left transition-colors',
				clickable
					? 'border-neutral-300 hover:border-neutral-400 cursor-pointer'
					: 'border-neutral-200 cursor-not-allowed opacity-60',
			].join(' ')}
		>
			<span className="font-semibold text-neutral-900">{seat.label}</span>
			{statusBadge(seat.status)}
			{seat.heldUntil && <Countdown heldUntil={seat.heldUntil} />}
			{loading && <span className="text-xs text-neutral-400">Holding…</span>}
		</button>
	)
}

function ConfirmationPanel({
	held,
	onCancel,
}: {
	held: HeldSeat
	onCancel: () => void
}) {
	const navigate = useNavigate()
	const [confirming, setConfirming] = useState(false)
	const remaining = useCountdown(held.heldUntil)

	useEffect(() => {
		if (remaining === 0) onCancel()
	}, [remaining, onCancel])

	const handleConfirm = async () => {
		if (remaining === 0) {
			onCancel()
			return
		}
		setConfirming(true)
		try {
			const confirmRes = await fetch(`/api/seats/${held.seatId}/confirm`, {
				method: 'POST',
				credentials: 'include',
			})
			if (confirmRes.status === 410) {
				onCancel()
				return
			}
			if (!confirmRes.ok) {
				return
			}
			await navigate({
				to: '/checkout/$seatId',
				params: { seatId: held.seatId },
			})
		} catch {
			setConfirming(false)
		}
	}

	const mins = Math.floor(remaining / 60)
	const secs = remaining % 60
	const isLowTime = remaining < 30

	if (remaining === 0) return null

	return (
		<div className="mb-6 border border-yellow-200 bg-yellow-50 p-6">
			<div className="flex flex-col gap-4">
				<div>
					<h2 className="text-lg font-bold text-neutral-900 mb-1">
						Confirm your selection
					</h2>
					<p className="text-sm text-neutral-600">
						Review your seat before proceeding to payment
					</p>
				</div>

				<div className="flex justify-between border-t border-yellow-200 pt-4">
					<span className="text-neutral-700">Seat:</span>
					<span className="font-semibold text-neutral-900">{held.label}</span>
				</div>

				<div className="flex justify-between">
					<span className="text-neutral-700">Price:</span>
					<span className="font-semibold text-neutral-900">$50.00</span>
				</div>

				<div className="border-t border-yellow-200 pt-4 text-center">
					<span className="text-sm text-neutral-600">
						Hold expires in{' '}
						<span
							className={isLowTime ? 'text-red-600 font-semibold' : 'font-medium'}
						>
							{mins}:{String(secs).padStart(2, '0')}
						</span>
					</span>
				</div>

				<div className="flex gap-3 pt-2">
					<button
						onClick={onCancel}
						disabled={confirming}
						className="flex-1 px-4 py-3 border border-neutral-300 text-neutral-700 font-medium hover:bg-neutral-50 disabled:opacity-50 transition-colors"
					>
						Cancel
					</button>
					<button
						onClick={handleConfirm}
						disabled={confirming || remaining === 0}
						className="flex-1 px-4 py-3 bg-neutral-900 text-white font-medium hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
					>
						{confirming ? 'Confirming...' : 'Confirm & Pay'}
					</button>
				</div>
			</div>
		</div>
	)
}

function Seats() {
	const [heldSeat, setHeldSeat] = useState<HeldSeat | null>(null)
	const { data: seats, isLoading, error } = useQuery<Seat[]>({
		queryKey: ['seats'],
		queryFn: () =>
			fetch('/api/seats', { credentials: 'include' }).then((r) => r.json()),
		refetchInterval: 10_000,
	})

	const handleHold = (held: HeldSeat) => {
		setHeldSeat(held)
	}

	const handleCancel = () => {
		setHeldSeat(null)
	}

	return (
		<div className="max-w-2xl mx-auto px-6 py-10">
			<div className="flex justify-between items-center mb-6">
				<h1 className="text-2xl font-bold text-neutral-900">Select a seat</h1>
				<Link
					to="/reservations"
					className="text-sm text-neutral-600 hover:text-neutral-900 underline"
				>
					My Reservations
				</Link>
			</div>

			{heldSeat && (
				<ConfirmationPanel held={heldSeat} onCancel={handleCancel} />
			)}

			{isLoading && (
				<div className="grid grid-cols-3 gap-4">
					{[1, 2, 3].map((i) => (
						<div key={i} className="h-28 bg-neutral-100 animate-pulse" />
					))}
				</div>
			)}

			{error && (
				<p className="text-sm text-red-600">
					Failed to load seats. Please refresh.
				</p>
			)}

			{seats && (
				<div className="grid grid-cols-3 gap-4">
					{seats.map((seat) => (
						<SeatCard key={seat.id} seat={seat} onHold={handleHold} />
					))}
				</div>
			)}
		</div>
	)
}
