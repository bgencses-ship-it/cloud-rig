import { saveConfig } from './config.js';

export function createProfileManager({ getConfig, configPath }) {
  function listProfiles() {
    const cfg = getConfig();
    return cfg.profiles.map((p) => ({
      ...p,
      active: p.id === cfg.activeProfileId
    }));
  }

  function getActiveProfile() {
    const cfg = getConfig();
    return cfg.profiles.find((p) => p.id === cfg.activeProfileId) || cfg.profiles[0];
  }

  function selectProfile(profileId) {
    const cfg = getConfig();
    const target = cfg.profiles.find((p) => p.id === profileId);
    if (!target) {
      const err = new Error(`Profil bulunamadı: ${profileId}`);
      err.status = 404;
      throw err;
    }
    cfg.activeProfileId = target.id;
    saveConfig(configPath, cfg);
    return {
      activeProfileId: target.id,
      profile: { ...target, active: true }
    };
  }

  return {
    listProfiles,
    getActiveProfile,
    selectProfile
  };
}
