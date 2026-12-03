#
# Build the app
#
FROM php:7.4-apache

# php:7.4-apache is based on Debian 11 (bullseye), which is end-of-life.
# Its package mirrors are being retired, so a plain apt-get can hit 404s.
# Try the sources in order and stop at the first one that works:
#   1. the image's default sources
#   2. deb.debian.org without the security/updates repos
#   3. archive.debian.org (where old Debian releases are moved)
RUN set -eux; \
    pkgs="unzip libzip-dev"; \
    try_install() { apt-get -o Acquire::Check-Valid-Until=false update && apt-get install -yqq --no-install-recommends $pkgs; }; \
    if ! try_install; then \
    echo "deb http://deb.debian.org/debian bullseye main" > /etc/apt/sources.list; \
    rm -f /etc/apt/sources.list.d/*; \
    if ! try_install; then \
    echo "deb http://archive.debian.org/debian bullseye main" > /etc/apt/sources.list; \
    try_install; \
    fi; \
    fi; \
    docker-php-ext-install pdo_mysql opcache zip; \
    rm -rf /var/lib/apt/lists/*

# Enable AutoProfile for PHP which is currently opt-in beta
RUN echo "instana.enable_auto_profile=1" > "/usr/local/etc/php/conf.d/zzz-instana-extras.ini"

# relax permissions on status
COPY status.conf /etc/apache2/mods-available/status.conf
# Enable Apache mod_rewrite and status
RUN a2enmod rewrite && a2enmod status

WORKDIR /var/www/html

COPY html/ /var/www/html

COPY --from=composer /usr/bin/composer /usr/bin/composer
RUN composer install

# This is important. Symfony needs write permissions and we
# dont know the context in which the container will run, i.e.
# which user will be forced from the outside so better play
# safe for this simple demo.
RUN rm -Rf /var/www/var/*
RUN chown -R www-data /var/www
RUN chmod -R 777 /var/www

