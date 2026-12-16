<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('flux_devices', function (Blueprint $table) {
            $table->id();
            $table->string('device_uuid', 64)->unique();
            $table->string('name', 64);
            $table->string('platform', 24);
            $table->string('transport', 24);
            $table->string('visibility', 24)->default('everyone');
            $table->string('pair_code', 6)->index();
            $table->string('lan_endpoint', 255)->nullable();
            $table->timestamp('last_seen_at')->index();
            $table->timestamps();
        });

        Schema::create('flux_device_pairs', function (Blueprint $table) {
            $table->id();
            $table->string('device_a_uuid', 64)->index();
            $table->string('device_b_uuid', 64)->index();
            $table->timestamps();
            $table->unique(['device_a_uuid', 'device_b_uuid']);
        });

        Schema::create('flux_transfer_sessions', function (Blueprint $table) {
            $table->id();
            $table->string('token', 32)->unique();
            $table->string('sender_uuid', 64)->index();
            $table->string('target_uuid', 64)->nullable()->index();
            $table->string('file_name', 255);
            $table->unsignedBigInteger('file_size');
            $table->string('transport', 24);
            $table->string('sas_code', 8);
            $table->string('pin_hash')->nullable();
            $table->unsignedInteger('max_downloads')->default(10);
            $table->unsignedInteger('download_count')->default(0);
            $table->string('status', 24)->default('pending');
            $table->timestamp('expires_at')->index();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('flux_transfer_sessions');
        Schema::dropIfExists('flux_device_pairs');
        Schema::dropIfExists('flux_devices');
    }
};
