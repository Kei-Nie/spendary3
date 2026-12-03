import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ command, isPreview, mode }) => {
  if (command === 'build') {
    const { VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY } = loadEnv(
      mode, process.cwd(), 'VITE_SUPABASE_',
    )
    if (!/^https:\/\/[^/?#]+\/?$/.test(VITE_SUPABASE_URL ?? '') ||
        !/^sb_publishable_[\w-]+$/.test(VITE_SUPABASE_PUBLISHABLE_KEY ?? '') ||
        VITE_SUPABASE_PUBLISHABLE_KEY === 'sb_publishable_replace_me') {
      throw new Error('Set VITE_SUPABASE_URL and a Supabase publishable key before building Spendary.')
    }
  }

  return {
    base: command === 'serve' && !isPreview ? '/' : '/spendary3/',
    plugins: [react()],
  }
})
