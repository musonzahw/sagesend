<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class TransferSessionController
{
    public function createSession(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'sender_uuid' => ['required', 'string', 'max:64'],
            'target_uuid' => ['nullable', 'string', 'max:64'],
            'file_name' => ['required', 'string', 'max:255'],
            'file_size' => ['required', 'integer', 'min:1'],
            'transport' => ['required', 'in:lan-wifi,wifi-http,bluetooth,hybrid'],
            'pin' => ['nullable', 'string', 'max:12'],
            'max_downloads' => ['nullable', 'integer', 'min:1', 'max:500'],
            'expires_minutes' => ['nullable', 'integer', 'min:1', 'max:10080'],
        ]);

        $token = Str::random(12);
        $sasCode = (string) random_int(1000, 9999);
        $expiresAt = now()->addMinutes($validated['expires_minutes'] ?? 60);

        $sessionId = DB::table('flux_transfer_sessions')->insertGetId([
            'token' => $token,
            'sender_uuid' => $validated['sender_uuid'],
            'target_uuid' => $validated['target_uuid'] ?? null,
            'file_name' => $validated['file_name'],
            'file_size' => $validated['file_size'],
            'transport' => $validated['transport'],
            'sas_code' => $sasCode,
            'pin_hash' => !empty($validated['pin']) ? Hash::make($validated['pin']) : null,
            'max_downloads' => $validated['max_downloads'] ?? 10,
            'download_count' => 0,
            'status' => 'pending',
            'expires_at' => $expiresAt,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json([
            'session_id' => $sessionId,
            'token' => $token,
            'sas_code' => $sasCode,
            'expires_at' => $expiresAt->toIso8601String(),
        ], 201);
    }

    public function accept(int $session): JsonResponse
    {
        DB::table('flux_transfer_sessions')
            ->where('id', $session)
            ->update(['status' => 'accepted', 'updated_at' => now()]);

        return response()->json(['status' => 'accepted']);
    }

    public function verifyPin(Request $request, string $token): JsonResponse
    {
        $record = DB::table('flux_transfer_sessions')->where('token', $token)->first();
        if (!$record || now()->greaterThan($record->expires_at)) {
            return response()->json(['error' => 'Transfer expired or missing'], 404);
        }

        if ($record->pin_hash && !Hash::check((string) $request->input('pin', ''), $record->pin_hash)) {
            return response()->json(['error' => 'Invalid PIN'], 401);
        }

        return response()->json([
            'verified' => true,
            'file_name' => $record->file_name,
            'file_size' => $record->file_size,
        ]);
    }
}
