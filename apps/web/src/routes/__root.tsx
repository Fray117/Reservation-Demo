import { Link, Outlet, createRootRoute } from '@tanstack/react-router'

import BetterAuthHeader from '../integrations/better-auth/header-user'

export const Route = createRootRoute({
	component: RootLayout,
})

function RootLayout() {
	return (
		<>
			<nav className="flex items-center justify-between px-6 py-3 border-b border-neutral-200">
				<Link to="/">
					<span className="font-semibold text-neutral-900">
						Seat Reservations
					</span>
				</Link>
				<BetterAuthHeader />
			</nav>
			<Outlet />
		</>
	)
}
