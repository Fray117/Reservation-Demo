import { createFileRoute, Link, useParams } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

export const Route = createFileRoute('/checkout/$seatId')({
	component: Checkout,
})

function Checkout() {
	const { seatId } = useParams({ from: '/checkout/$seatId' })
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		let cancelled = false

		const run = async () => {
			try {
				const res = await fetch('/api/checkout', {
					method: 'POST',
					credentials: 'include',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ seatId }),
				})

				if (cancelled) return

				if (res.status === 410) {
					setError('expired')
					return
				}

				if (!res.ok) {
					setError('error')
					return
				}

				const data = (await res.json()) as { url: string }
				if (!cancelled) {
					window.location.href = data.url
				}
			} catch {
				if (!cancelled) setError('error')
			}
		}

		void run()
		return () => {
			cancelled = true
		}
	}, [seatId])

	if (error === 'expired') {
		return (
			<div className="flex flex-col items-center justify-center min-h-[calc(100vh-56px)] gap-4">
				<p className="text-lg font-medium text-neutral-900">
					Hold expired
				</p>
				<Link
					to="/seats"
					className="text-sm underline text-neutral-600 hover:text-neutral-900-50"
				>
					Back to seats
				</Link>
			</div>
		)
	}

	if (error) {
		return (
			<div className="flex flex-col items-center justify-center min-h-[calc(100vh-56px)] gap-4">
				<p className="text-lg font-medium text-neutral-900">
					Something went wrong
				</p>
				<Link
					to="/seats"
					className="text-sm underline text-neutral-600 hover:text-neutral-900-50"
				>
					Back to seats
				</Link>
			</div>
		)
	}

	return (
		<div className="flex items-center justify-center min-h-[calc(100vh-56px)]">
			<p className="text-neutral-600">
				Redirecting to payment…
			</p>
		</div>
	)
}
