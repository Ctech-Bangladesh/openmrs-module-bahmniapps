'use strict';

angular.module('bahmni.registration')
    .controller('NavigationController', ['$scope', '$rootScope', '$location', 'sessionService', '$window', 'appService', '$sce',
        function ($scope, $rootScope, $location, sessionService, $window, appService, $sce) {
            $scope.extensions = appService.getAppDescriptor().getExtensions("org.bahmni.registration.navigation", "link");
            var path = $location.path();
            $scope.hasPrint = !(path === "/search" || path === "/patient/new");
            // UHC: link to the hospital-only "dghs" e-appointment page; shown only when "eAppointmentEnable" is truthy
            $scope.eAppointmentEnable = !!appService.getAppDescriptor().getConfigValue("eAppointmentEnable");
            $scope.eAppointmentUrl = "/openmrs/module/dghs/e-appointments.form";
            $scope.goTo = function (url) {
                if ($window.localStorage.getItem('healthId') && url === '/patient/new') {
                    $window.location.reload();
                    $window.localStorage.removeItem('healthId');
                } else {
                    $window.localStorage.removeItem('healthId');
                    $location.url(url);
                }
            };
            $scope.hospitalName = $window.localStorage.getItem('hospitalName');
            $scope.htmlLabel = function (label) {
                return $sce.trustAsHtml(label);
            };

            $scope.logout = function () {
                $rootScope.errorMessage = null;
                sessionService.destroy().then(
                    function () {
                        $window.location = "../home/";
                    }
                );
            };

            $scope.sync = function () {
            };
        }]);
