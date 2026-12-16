import { useMemo } from 'react';
import { Screen } from '../components/Layout';
import HutMap from '../components/HutMap';
import { allClusters, loadSurveys } from '../storage';

export default function MapScreen({ nav, user }) {
  const clusters = useMemo(allClusters, []);
  const surveys = useMemo(() => loadSurveys().map((s) => ({
    id: s.id, clusterId: s.clusterId, hutNo: s.hut.hutNo, hutFloor: s.hut.hutFloor,
    name: [s.owner.name, s.owner.surname].filter(Boolean).join(' '), status: s.status, gps: s.gps,
    len: s.owner.len, wid: s.owner.wid, family: s.owner.family, surveyor: user.name,
  })), []);

  return (
    <Screen nav={nav} tab="map" flush bare>
      <HutMap clusters={clusters} surveys={surveys}
        onOpen={(id) => nav.go('survey', { id, tab: 0 })}
        onCluster={(c) => nav.go('cluster', { cluster: c })} />
    </Screen>
  );
}
