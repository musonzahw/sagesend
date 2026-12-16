<?php

use App\Http\Controllers\DevicePairingController;
use App\Http\Controllers\TransferSessionController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function () {
    Route::get('/docs/openapi.json', function () {
        $specPath = base_path('../openapi.json');
        abort_unless(file_exists($specPath), 404);
        return response()->file($specPath, ['Content-Type' => 'application/json']);
    });

    Route::post('/devices/announce', [DevicePairingController::class, 'announce']);
    Route::get('/devices/nearby', [DevicePairingController::class, 'nearby']);
    Route::post('/devices/pair', [DevicePairingController::class, 'requestPair']);
    Route::post('/devices/pair/accept', [DevicePairingController::class, 'acceptPair']);

    Route::post('/transfers/session', [TransferSessionController::class, 'createSession']);
    Route::post('/transfers/{session}/accept', [TransferSessionController::class, 'accept']);
    Route::post('/links/{token}/verify', [TransferSessionController::class, 'verifyPin']);
});
