import { createAuthClient } from 'better-auth/react'

// Vite proxy handles other browser API calls (e.g., /api/seats, /api/checkout).
export const authClient = createAuthClient({})
