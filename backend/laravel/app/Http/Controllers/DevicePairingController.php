<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class DevicePairingController
{
    public function announce(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'device_uuid' => ['required', 'string', 'max:64'],
            'name' => ['required', 'string', 'max:64'],
            'platform' => ['required', 'in:Windows,macOS,Linux,iOS,Android,Web'],
            'transport' => ['required', 'in:lan-wifi,wifi-http,bluetooth,hybrid'],
            'visibility' => ['required', 'in:everyone,contacts,hidden'],
            'pair_code' => ['required', 'string', 'size:6'],
            'lan_endpoint' => ['nullable', 'string', 'max:255'],
        ]);

        DB::table('flux_devices')->updateOrInsert(
            ['device_uuid' => $validated['device_uuid']],
            [
                'name' => $validated['name'],
                'platform' => $validated['platform'],
                'transport' => $validated['transport'],
                'visibility' => $validated['visibility'],
                'pair_code' => $validated['pair_code'],
                'lan_endpoint' => $validated['lan_endpoint'] ?? null,
                'last_seen_at' => now(),
                'updated_at' => now(),
                'created_at' => now(),
            ]
        );

        return response()->json([
            'status' => 'announced',
            'device_uuid' => $validated['device_uuid'],
            'pair_code' => $validated['pair_code'],
        ]);
    }

    public function nearby(Request $request): JsonResponse
    {
        $viewerUuid = (string) $request->query('exclude', '');

        $pairedIds = DB::table('flux_device_pairs')
            ->where('device_a_uuid', $viewerUuid)
            ->pluck('device_b_uuid')
            ->all();

        $devices = DB::table('flux_devices')
            ->where('visibility', '!=', 'hidden')
            ->where('device_uuid', '!=', $viewerUuid)
            ->where('last_seen_at', '>=', now()->subMinutes(5))
            ->get()
            ->filter(function ($d) use ($pairedIds) {
                if ($d->visibility === 'contacts') {
                    return in_array($d->device_uuid, $pairedIds, true);
                }
                return true;
            })
            ->values();

        return response()->json(['peers' => $devices]);
    }

    public function requestPair(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'requester_uuid' => ['required', 'string', 'max:64'],
            'target_pair_code' => ['required', 'string', 'size:6'],
            'pairing_mode' => ['nullable', 'in:qr-code,bluetooth,hotspot-lan'],
            'auto_pair' => ['nullable', 'boolean'],
        ]);

        $pairingMode = $validated['pairing_mode'] ?? 'qr-code';

        $target = DB::table('flux_devices')
            ->where('pair_code', $validated['target_pair_code'])
            ->where('device_uuid', '!=', $validated['requester_uuid'])
            ->first();

        if (!$target) {
            return response()->json(['error' => 'No active device found for pair code'], 404);
        }

        if (!empty($validated['auto_pair'])) {
            $this->storeSymmetricPair($validated['requester_uuid'], $target->device_uuid);
            return response()->json([
                'status' => 'paired',
                'pairing_mode' => $pairingMode,
                'peer_uuid' => $target->device_uuid,
                'peer_name' => $target->name,
            ]);
        }

        return response()->json([
            'status' => 'pending_confirmation',
            'pairing_mode' => $pairingMode,
            'peer_uuid' => $target->device_uuid,
            'peer_name' => $target->name,
        ]);
    }

    public function acceptPair(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'acceptor_uuid' => ['required', 'string', 'max:64'],
            'requester_uuid' => ['required', 'string', 'max:64'],
        ]);

        $this->storeSymmetricPair($validated['acceptor_uuid'], $validated['requester_uuid']);

        return response()->json(['status' => 'paired']);
    }

    private function storeSymmetricPair(string $a, string $b): void
    {
        DB::table('flux_device_pairs')->updateOrInsert(
            ['device_a_uuid' => $a, 'device_b_uuid' => $b],
            ['updated_at' => now(), 'created_at' => now()]
        );
        DB::table('flux_device_pairs')->updateOrInsert(
            ['device_a_uuid' => $b, 'device_b_uuid' => $a],
            ['updated_at' => now(), 'created_at' => now()]
        );
    }
}
