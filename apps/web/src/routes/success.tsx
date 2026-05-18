import { createFileRoute, useSearch } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { z } from 'zod'

const searchSchema = z.object({
	session_id: z.string(),
})

export const Route = createFileRoute('/success')({
	validateSearch: searchSchema,
	component: Success,
})

type State =
	| { status: 'loading' }
	| { status: 'confirmed'; seatLabel: string }
	| { status: 'timeout' }
	| { status: 'error' }

interface Reservation {
	seatLabel: string
}

function Success() {
	const { session_id } = useSearch({ from: '/success' })
	const [state, setState] = useState<State>({ status: 'loading' })

	useEffect(() => {
		let stopped = false
		const deadline = Date.now() + 15_000

		const poll = async () => {
			while (!stopped) {
				if (Date.now() >= deadline) {
					if (!stopped) setState({ status: 'timeout' })
					return
				}

				try {
					const res = await fetch(
						`/api/reservations/by-session/${session_id}`,
						{ credentials: 'include' },
					)

					if (stopped) return

					if (res.ok) {
						const data = (await res.json()) as Reservation
						setState({ status: 'confirmed', seatLabel: data.seatLabel })
						return
					}
				} catch {
					if (stopped) return
					setState({ status: 'error' })
					return
				}

				await new Promise((resolve) => setTimeout(resolve, 1_000))
			}
		}

		void poll()
		return () => {
			stopped = true
		}
	}, [session_id])

	if (state.status === 'loading') {
		return (
			<div className="flex items-center justify-center min-h-[calc(100vh-56px)]">
				<p className="text-neutral-600">
					Confirming payment…
				</p>
			</div>
		)
	}

	if (state.status === 'confirmed') {
		return (
			<div className="flex flex-col items-center justify-center min-h-[calc(100vh-56px)] gap-4">
				<div className="flex flex-col items-center gap-2 border border-green-300 p-8">
					<p className="text-lg font-semibold text-green-800">
						Reservation confirmed
					</p>
					<p className="text-neutral-700">
						Seat: <span className="font-medium">{state.seatLabel}</span>
					</p>
				</div>
			</div>
		)
	}

	return (
		<div className="flex items-center justify-center min-h-[calc(100vh-56px)]">
			<p className="text-neutral-600 text-center max-w-xs">
				Taking longer than expected — check your email.
			</p>
		</div>
	)
}
