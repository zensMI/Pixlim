<?php
/**
 * Plugin Name: Pixlim Image Optimizer
 * Plugin URI:  https://github.com/pixlim/pixlim
 * Description: Optimizes images on upload using the Pixlim CLI (cli/pixlim-cli.js). Runs locally; nothing is sent to external services.
 * Version:     1.0.0
 * Requires PHP: 7.4
 * Author:      Pixlim
 * License:     MIT
 * License URI: https://opensource.org/licenses/MIT
 * Text Domain: pixlim-optimizer
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit; // Block direct access.
}

/**
 * MIME types and extensions that Pixlim can process.
 *
 * @return array<string,string> Map of lowercase extension => MIME type.
 */
function pixlim_allowed_types() {
	return array(
		'jpg'  => 'image/jpeg',
		'jpeg' => 'image/jpeg',
		'png'  => 'image/png',
		'webp' => 'image/webp',
		'avif' => 'image/avif',
		'gif'  => 'image/gif',
		'bmp'  => 'image/bmp',
		'tif'  => 'image/tiff',
		'tiff' => 'image/tiff',
	);
}

/**
 * Build the escaped command line for the Pixlim CLI.
 *
 * Every dynamic value goes through escapeshellarg(), and the file path
 * follows a "--" separator so it can never be parsed as an option.
 *
 * @param string $file    Absolute path of the uploaded image.
 * @param int    $quality 1-100.
 * @return string|null Command line, or null if configuration is invalid.
 */
function pixlim_build_command( $file, $quality = 82 ) {
	$cli = defined( 'PIXLIM_CLI_PATH' ) ? PIXLIM_CLI_PATH : '';
	$cli = apply_filters( 'pixlim_cli_path', $cli );
	if ( ! is_string( $cli ) || '' === $cli || ! is_file( $cli ) ) {
		return null;
	}
	$node    = defined( 'PIXLIM_NODE_PATH' ) ? PIXLIM_NODE_PATH : 'node';
	$quality = max( 1, min( 100, (int) $quality ) );

	$parts = array(
		escapeshellarg( $node ),
		escapeshellarg( $cli ),
		'--format',
		escapeshellarg( 'original' ),
		'--quality',
		escapeshellarg( (string) $quality ),
		'--overwrite',
		'--',
		escapeshellarg( $file ),
	);
	return implode( ' ', $parts );
}

/**
 * wp_handle_upload filter: optimize the uploaded image in place.
 *
 * @param array $upload { file, url, type } as produced by wp_handle_upload().
 * @return array Unmodified upload array (optimization failures never block uploads).
 */
function pixlim_handle_upload( $upload ) {
	if ( ! is_array( $upload ) || ! empty( $upload['error'] ) || empty( $upload['file'] ) || empty( $upload['type'] ) ) {
		return $upload;
	}
	if ( ! function_exists( 'exec' ) ) {
		return $upload;
	}

	$file    = (string) $upload['file'];
	$ext     = strtolower( pathinfo( $file, PATHINFO_EXTENSION ) );
	$allowed = pixlim_allowed_types();
	$type    = strtolower( (string) $upload['type'] );

	if ( ! isset( $allowed[ $ext ] ) || ! in_array( $type, $allowed, true ) || ! is_file( $file ) ) {
		return $upload; // Skip non-images (pdf, video, svg, ...).
	}

	$quality = (int) apply_filters( 'pixlim_quality', 82 );
	$command = pixlim_build_command( $file, $quality );
	if ( null === $command ) {
		return $upload;
	}

	$output = array();
	$status = 0;
	exec( $command . ' 2>&1', $output, $status );
	if ( 0 !== $status && function_exists( 'error_log' ) ) {
		error_log( 'Pixlim optimizer failed (exit ' . $status . '): ' . implode( ' ', $output ) );
	}
	return $upload;
}
add_filter( 'wp_handle_upload', 'pixlim_handle_upload', 10, 1 );
