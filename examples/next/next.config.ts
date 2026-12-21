import type { NextConfig } from 'next';

// Nothing to set for ImgAlchemy. `agentRules` keeps `next dev` from writing files here.
const config: NextConfig = { agentRules: false };

export default config;
