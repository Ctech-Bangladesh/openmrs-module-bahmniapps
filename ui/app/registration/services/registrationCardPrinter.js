'use strict';

angular.module('bahmni.registration')
    .factory('registrationCardPrinter', ['printer', function (printer) {
        // UHC: "observations" (6th argument) is the extra model read by the hospital's print templates
        var print = function (templatePath, patient, obs, encounterDateTime, location, observations) {
            templatePath = templatePath || "views/nolayoutfound.html";
            printer.print(templatePath, {patient: patient, today: new Date(), obs: obs || {}, encounterDateTime: encounterDateTime, location: location, observations: observations || {} });
        };

        return {
            print: print
        };
    }]);
